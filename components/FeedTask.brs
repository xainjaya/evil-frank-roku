sub init()
    m.top.functionName = "fetchIt"
end sub

sub fetchIt()
    out = { tag: m.top.tag, data: invalid }
    req = CreateObject("roUrlTransfer")
    req.SetCertificatesFile("common:/certs/ca-bundle.crt")
    req.InitClientCertificates()
    req.SetUrl(m.top.url)
    req.EnableEncodings(true)
    s = req.GetToString()
    if s <> invalid and s <> "" then
        out.data = ParseJson(s)
    end if
    m.top.result = out
end sub
