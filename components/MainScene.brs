' Evil Frank TV for Roku.
' Up / Down  = channel up / down        OK or Left = channel list
' Right      = On Demand   * (Info) = show the banner   Back = exit
' It plays its own clock-synced schedule, read from the feed folder of the evil-frank-roku GitHub repo (see source/config.brs).

sub init()
    m.base = FeedBase()
    m.video = m.top.findNode("video")
    m.card = m.top.findNode("card")
    m.cardTitle = m.top.findNode("cardTitle")
    m.cardSub = m.top.findNode("cardSub")
    m.osd = m.top.findNode("osd")
    m.osdCh = m.top.findNode("osdCh")
    m.osdTitle = m.top.findNode("osdTitle")
    m.osdNext = m.top.findNode("osdNext")
    m.guide = m.top.findNode("guide")
    m.list = m.top.findNode("list")
    m.listHead = m.top.findNode("listHead")
    m.listHint = m.top.findNode("listHint")
    m.tick = m.top.findNode("tick")
    m.osdTimer = m.top.findNode("osdTimer")

    m.channels = []
    m.sched = {}
    m.pending = {}
    m.tasks = []
    m.failed = {}
    m.mode = "live"
    m.listMode = "guide"
    m.listOpen = false
    m.playing = ""
    m.ci = 0
    m.focusIdx = 0
    m.odChannel = 0
    m.odItems = []
    m.odIndex = 0
    m.odCache = {}
    m.waitingPlay = false
    m.stall = 0
    m.odPlayingChannel = -1
    m.pendingOd = invalid
    m.lastTry = {}
    m.tries = 0

    big = CreateObject("roSGNode", "Font")
    big.uri = "font:LargeBoldSystemFont"
    mid = CreateObject("roSGNode", "Font")
    mid.uri = "font:MediumBoldSystemFont"
    small = CreateObject("roSGNode", "Font")
    small.uri = "font:SmallSystemFont"
    m.cardTitle.font = big
    m.cardSub.font = mid
    m.osdCh.font = mid
    m.osdTitle.font = big
    m.osdNext.font = small
    m.listHead.font = mid
    m.listHint.font = small

    m.video.observeField("state", "onVideoState")
    m.list.observeField("itemSelected", "onListSelected")
    m.list.observeField("itemFocused", "onListFocused")
    m.tick.observeField("fire", "onTick")
    m.osdTimer.observeField("fire", "onOsdHide")

    showCard("EVIL FRANK TV", "Tuning in...")
    fetchFeed("channels.json", "channels")
    m.tick.control = "start"
    m.top.setFocus(true)
end sub

' ---------------------------------------------------------------- helpers

function nowSec() as integer
    d = CreateObject("roDateTime")
    return d.AsSeconds()
end function

function fmtTime(s as integer) as string
    d = CreateObject("roDateTime")
    d.FromSeconds(s)
    d.ToLocalTime()
    h = d.GetHours()
    ap = "AM"
    if h >= 12 then ap = "PM"
    h = h mod 12
    if h = 0 then h = 12
    return h.ToStr() + ":" + Right("0" + d.GetMinutes().ToStr(), 2) + " " + ap
end function

function fmtLen(s as integer) as string
    mins = Int(s / 60)
    if mins >= 60 then
        return Int(mins / 60).ToStr() + "h " + Right("0" + (mins mod 60).ToStr(), 2) + "m"
    end if
    return mins.ToStr() + "m"
end function

function padNum(n as integer) as string
    return Right("0" + n.ToStr(), 2)
end function

sub showCard(title as string, subtitle as string)
    m.cardTitle.text = title
    m.cardSub.text = subtitle
    m.card.visible = true
end sub

sub saveChannel()
    reg = CreateObject("roRegistrySection", "evilfrank")
    reg.Write("ch", m.channels[m.ci].k)
    reg.Flush()
end sub

' ---------------------------------------------------------------- feeds

sub fetchFeed(file as string, tag as string)
    if m.pending[tag] <> invalid then return
    t = CreateObject("roSGNode", "FeedTask")
    t.url = m.base + file
    t.tag = tag
    t.observeField("result", "onFeed")
    m.pending[tag] = true
    m.tasks.Push(t)
    t.control = "RUN"
end sub

sub onFeed(event as object)
    r = event.getData()
    tag = r.tag
    print "EFTV feed "; tag; " ok="; (r.data <> invalid)
    m.pending.Delete(tag)
    keep = []
    for each t in m.tasks
        if t.tag <> tag then keep.Push(t)
    end for
    m.tasks = keep

    if tag = "channels" then
        if r.data = invalid then
            showCard("NO SIGNAL", "Can't reach the feed. Check the internet and the repo name in source/config.brs. Trying again...")
            return
        end if
        if r.data.channels = invalid then
            showCard("NO SIGNAL", "The feed has no channels yet. Run Build feed on GitHub.")
            return
        end if
        gotChannels(r.data)
    else if Left(tag, 2) = "s_" then
        k = Mid(tag, 3)
        if r.data = invalid then
            if m.sched[k] = invalid and m.channels.Count() > 0 then
                if m.channels[m.ci].k = k and m.mode = "live" then
                    showCard("NO SIGNAL", "This channel's schedule isn't available yet. Try another channel, or run Build feed again.")
                end if
            end if
            return
        end if
        first = (m.sched[k] = invalid)
        r.data.got = nowSec()
        m.sched[k] = r.data
        if first then m.playing = ""
    else if Left(tag, 3) = "od_" then
        gotOd(Mid(tag, 4), r.data)
    end if
end sub

sub gotChannels(data as object)
    m.channels = []
    for each c in data.channels
        if c.ok = true then m.channels.Push(c)
    end for
    if m.channels.Count() = 0 then
        showCard("NO SIGNAL", "The channel list is empty. The catalog may still be building.")
        return
    end if
    reg = CreateObject("roRegistrySection", "evilfrank")
    saved = ""
    if reg.Exists("ch") then saved = reg.Read("ch")
    m.ci = 0
    for i = 0 to m.channels.Count() - 1
        if m.channels[i].k = saved then m.ci = i
    end for
    m.playing = ""
end sub

' ---------------------------------------------------------------- the clock: what should be on right now

function findEntry(sc as object, now as integer) as integer
    i = 0
    for each x in sc.e
        if x[0] <= now and now < x[1] then return i
        i = i + 1
    end for
    return -1
end function

sub checkStall()
    s = m.video.state
    if m.waitingPlay = true and s <> "playing" and s <> "paused" then
        m.stall = m.stall + 1
        if m.stall >= 60 then
            m.waitingPlay = false
            m.stall = 0
            print "EFTV stalled, giving up on this tape"
            if m.mode = "od" then
                showCard("TAPE UNAVAILABLE", "That tape would not start. Skipping to the next one...")
                odAdvance(1)
            else
                m.failed[m.playing] = true
                m.video.control = "stop"
                m.waitingPlay = false
                showCard("TAPE UNAVAILABLE", "That tape would not start. It will come back on the next show.")
            end if
        end if
    else
        m.stall = 0
    end if
end sub

sub onTick()
    checkStall()
    if m.channels.Count() = 0 then
        m.tries = m.tries + 1
        if m.tries mod 5 = 0 then fetchFeed("channels.json", "channels")
        return
    end if
    if m.mode <> "live" then return

    ch = m.channels[m.ci]
    k = ch.k
    now = nowSec()
    sc = m.sched[k]
    if sc = invalid then
        last = m.lastTry[k]
        tryNow = true
        if last <> invalid then
            if now - last < 5 then tryNow = false
        end if
        if tryNow then
            m.lastTry[k] = now
            fetchFeed(k + ".json", "s_" + k)
        end if
        return
    end if
    if now - sc.got > 120 then
        if now - sc.got > 3600 or now > sc.hi - 7200 then fetchFeed(k + ".json", "s_" + k)
    end if

    idx = findEntry(sc, now)
    if idx < 0 then
        if m.playing <> "none" then
            m.playing = "none"
            m.video.control = "stop"
            m.waitingPlay = false
            showCard("NO SIGNAL", "Nothing is scheduled right now. The schedule refreshes every few hours.")
        end if
        return
    end if
    e = sc.e[idx]
    key = k + "@" + e[0].ToStr()
    if key = m.playing then return
    m.playing = key
    m.curIdx = idx
    print "EFTV live "; k; " -> "; e[2]

    if e[3] = "" then
        m.video.control = "stop"
        m.waitingPlay = false
        showCard("STATION BREAK", "Back in a moment...")
    else if m.failed[key] <> invalid then
        m.video.control = "stop"
        m.waitingPlay = false
        showCard("TAPE UNAVAILABLE", "Frank is fixing this tape. Try another channel.")
    else
        playUrl(e[3], e[2], (now - e[0]) + e[4])
    end if
    showOsd()
end sub

sub playUrl(url as string, title as string, start as integer)
    c = CreateObject("roSGNode", "ContentNode")
    c.url = url
    c.title = title
    c.streamFormat = "mp4"
    if LCase(Right(url, 4)) = ".mkv" then c.streamFormat = "mkv"
    if start > 3 then c.PlayStart = start
    m.video.content = c
    m.video.control = "play"
    m.waitingPlay = true
    m.stall = 0
    showCard("TUNING", title)
end sub

sub onVideoState()
    s = m.video.state
    print "EFTV video state: "; s
    if s = "playing" then
        m.waitingPlay = false
        m.card.visible = false
    else if s = "error" then
        m.waitingPlay = false
        if m.mode = "od" then
            showCard("TAPE UNAVAILABLE", "Skipping to the next tape...")
            odAdvance(1)
        else
            m.failed[m.playing] = true
            showCard("TAPE UNAVAILABLE", "Frank is fixing this tape. It will come back on the next show.")
        end if
    else if s = "finished" then
        if m.mode = "od" then
            odAdvance(1)
        else
            showCard("STATION BREAK", "Back in a moment...")
        end if
    end if
end sub

' ---------------------------------------------------------------- on-screen banner

sub showOsd()
    if m.channels.Count() = 0 then return
    ch = m.channels[m.ci]
    m.osdCh.text = "CH " + padNum(ch.n) + "   " + UCase(ch.name)
    if m.mode = "od" then
        it = m.odItems[m.odIndex]
        m.osdTitle.text = it[0]
        m.osdNext.text = "ON DEMAND   " + fmtLen(it[2]) + "     Back = tape list     * = live TV"
    else
        sc = m.sched[ch.k]
        if sc <> invalid and m.curIdx <> invalid then
            e = sc.e[m.curIdx]
            m.osdTitle.text = e[2]
            nx = ""
            if m.curIdx + 1 < sc.e.Count() then
                n = sc.e[m.curIdx + 1]
                nx = "Up next at " + fmtTime(n[0]) + ":  " + n[2]
            end if
            m.osdNext.text = fmtTime(e[0]) + " - " + fmtTime(e[1]) + "     " + nx
        end if
    end if
    m.osd.visible = true
    m.osdTimer.control = "stop"
    m.osdTimer.control = "start"
end sub

sub onOsdHide()
    m.osd.visible = false
end sub

' ---------------------------------------------------------------- channel list and On Demand
' List modes:  "guide" = live channels   "odch" = On Demand channel picker   "od" = tapes on one channel

sub openList(mode as string)
    m.listMode = mode
    root = CreateObject("roSGNode", "ContentNode")
    jump = 0
    if mode = "guide" then
        m.listHead.text = "CHANNELS"
        m.listHint.text = "OK watch      Right On Demand      Back close"
        for each c in m.channels
            n = root.CreateChild("ContentNode")
            n.title = padNum(c.n) + "   " + c.name
        end for
        jump = m.ci
    else if mode = "odch" then
        m.listHead.text = "ON DEMAND"
        m.listHint.text = "OK pick a channel      Back close"
        for each c in m.channels
            n = root.CreateChild("ContentNode")
            n.title = c.name
        end for
        jump = m.odChannel
    else
        m.listHead.text = "ON DEMAND  " + UCase(m.channels[m.odChannel].name)
        m.listHint.text = "OK play      Back to channels"
        for each it in m.odItems
            n = root.CreateChild("ContentNode")
            n.title = it[0] + "  [" + fmtLen(it[2]) + "]"
        end for
        if m.mode = "od" and m.odPlayingChannel = m.odChannel then jump = m.odIndex
    end if
    m.list.content = root
    m.list.jumpToItem = jump
    m.focusIdx = jump
    m.guide.visible = true
    m.listOpen = true
    m.list.setFocus(true)
end sub

sub closeList()
    m.guide.visible = false
    m.listOpen = false
    m.top.setFocus(true)
end sub

sub onListFocused()
    m.focusIdx = m.list.itemFocused
end sub

sub onListSelected()
    i = m.list.itemSelected
    if m.listMode = "guide" then
        tuneTo(i)
        closeList()
    else if m.listMode = "odch" then
        openOnDemand(i)
    else
        m.odIndex = i
        m.odPlayingChannel = m.odChannel
        m.mode = "od"
        closeList()
        odPlay()
    end if
end sub

sub tuneTo(i as integer)
    m.ci = i
    if m.ci < 0 then m.ci = m.channels.Count() - 1
    if m.ci >= m.channels.Count() then m.ci = 0
    saveChannel()
    m.mode = "live"
    m.playing = ""
    m.video.control = "stop"
    m.waitingPlay = false
    showCard("TUNING", "CH " + padNum(m.channels[m.ci].n) + "  " + m.channels[m.ci].name)
end sub

sub openOnDemand(i as integer)
    m.odChannel = i
    k = m.channels[i].k
    if m.odCache[k] <> invalid then
        m.odItems = m.odCache[k]
        openList("od")
        return
    end if
    m.listHint.text = "Loading tapes..."
    m.pendingOd = i
    fetchFeed("od/" + k + ".json", "od_" + k)
end sub

sub gotOd(k as string, data as dynamic)
    if data = invalid then
        m.listHint.text = "Could not load this channel. Try again."
        m.pendingOd = invalid
        return
    end if
    if data.e = invalid then
        m.listHint.text = "No tapes are listed for this channel yet."
        m.pendingOd = invalid
        return
    end if
    if data.e.Count() = 0 then
        m.listHint.text = "No tapes are listed for this channel yet."
        m.pendingOd = invalid
        return
    end if
    m.odCache[k] = data.e
    if m.pendingOd = invalid then return
    if m.channels[m.pendingOd].k <> k then return
    m.pendingOd = invalid
    m.odItems = data.e
    openList("od")
end sub

sub odPlay()
    if m.odIndex < 0 or m.odIndex >= m.odItems.Count() then
        exitOnDemand()
        return
    end if
    it = m.odItems[m.odIndex]
    playUrl(it[1], it[0], 0)
    showOsd()
end sub

sub odAdvance(d as integer)
    m.odIndex = m.odIndex + d
    if m.odIndex < 0 or m.odIndex >= m.odItems.Count() then
        exitOnDemand()
        return
    end if
    odPlay()
end sub

sub exitOnDemand()
    m.mode = "live"
    m.playing = ""
    m.video.control = "stop"
    m.waitingPlay = false
    showCard("TUNING", m.channels[m.ci].name)
end sub

' ---------------------------------------------------------------- remote control

function onKeyEvent(key as string, press as boolean) as boolean
    if not press then return false
    print "EFTV key "; key
    if m.channels.Count() = 0 then return false

    if m.listOpen then
        if key = "back" then
            if m.listMode = "od" then
                openList("odch")
            else
                closeList()
            end if
            return true
        else if key = "left" and m.listMode = "guide" then
            closeList()
            return true
        else if key = "right" and m.listMode = "guide" then
            m.odChannel = m.focusIdx
            openOnDemand(m.focusIdx)
            return true
        else if key = "options" then
            closeList()
            if m.mode = "od" then exitOnDemand()
            return true
        end if
        return false
    end if

    if m.mode = "od" then
        if key = "back" then
            openList("od")
            return true
        else if key = "options" then
            exitOnDemand()
            return true
        else if key = "play" then
            if m.video.state = "paused" then
                m.video.control = "resume"
            else
                m.video.control = "pause"
            end if
            return true
        else if key = "fastforward" then
            m.video.seek = m.video.position + 30
            return true
        else if key = "rewind" then
            m.video.seek = m.video.position - 15
            if m.video.position < 15 then m.video.seek = 0
            return true
        else if key = "right" then
            odAdvance(1)
            return true
        else if key = "left" then
            odAdvance(-1)
            return true
        else if key = "up" or key = "down" then
            openList("odch")
            return true
        else if key = "info" or key = "OK" then
            showOsd()
            return true
        end if
        return false
    end if

    if key = "up" then
        tuneTo(m.ci + 1)
        return true
    else if key = "down" then
        tuneTo(m.ci - 1)
        return true
    else if key = "OK" or key = "left" then
        openList("guide")
        return true
    else if key = "right" then
        m.odChannel = m.ci
        openList("odch")
        return true
    else if key = "info" or key = "options" then
        showOsd()
        return true
    end if
    return false
end function
