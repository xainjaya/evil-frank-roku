# Evil Frank TV for Roku (its own app, its own schedule)

A separate project from the website. It has 36 channels: Frank's cable box (Nirvanna, Nathan Fielder, the cartoon and kids channels) plus 15 movie channels. Each channel plays its 80 most-watched tapes (70 for movies) on its own clock, and there is a full On Demand section. It is not synced to evilfrank.com. It only borrows the website's public tape lists.

## Set up (one time)
1. **GitHub:** make a new **public** repo called `evil-frank-roku`. Upload everything in this folder to it (keep the folders: `tools/`, `.github/workflows/`, `feed/`, `config.json`).
   If your GitHub name is not `xainjaya`, or you named the repo differently, edit `source/config.brs` to match before step 4.
2. In the repo: **Actions > Build feed > Run workflow**. (If Actions asks, allow workflows. In Settings > Actions > General > Workflow permissions, pick "Read and write permissions".) When it is green, open  
   `https://raw.githubusercontent.com/xainjaya/evil-frank-roku/main/feed/channels.json`  
   If you see channel names, the feed works. It then rebuilds itself every 6 hours.
   (This needs the website's catalog to exist, since that is where the tape lists come from.)
3. **Roku IP:** Settings > Network > About.
4. **Install:** on your computer open `http://<roku-ip>`, log in as `rokudev` with your developer password, upload `evil-frank-tv-roku.zip`, click Install.

## Change what is on it
Edit `config.json` in the repo, then run Build feed again:
- `tv` / `movies`: the channel keys shown (keys come from the website's lineup; anything not listed is left off).
- `best` / `bestMovies`: how many top tapes each channel airs (smaller = only the very best, repeats sooner).
- `onDemand`: how many tapes each channel lists in On Demand.
- `minMinutes` / `maxMinutes` (and the `movie...` pair): tape length limits.

## Remote
**Live TV:** Up/Down = channel up/down · OK or Left = channel list · Right = On Demand · * = show the banner · Back = exit
**On Demand:** pick a channel, then a tape (the most-watched first). While watching: Play/Pause, Rewind 15s, Fast-forward 30s, Left/Right = previous/next tape, Back = tape list, * = back to live TV. When a tape ends the next one plays.

## If something is wrong
- **NO SIGNAL:** the feed is not published yet (step 2), the repo is private, or the name in `source/config.brs` does not match your repo.
- **TAPE UNAVAILABLE:** that file will not play on Roku. It moves on at the next show.
- **Log:** `telnet <roku-ip> 8085`. The app prints lines starting with `EFTV` (feed loaded, what tape started, keys, stalls). Send me those if something misbehaves.
- **A tape that never starts** is skipped after 60 seconds (next tape in On Demand, next show on live TV).
- To rebuild the install zip: `node zip.mjs` (Mac/Linux/Git Bash).
