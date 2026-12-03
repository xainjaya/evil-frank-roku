' Where the app reads its schedule from. This is the "feed" folder of YOUR evil-frank-roku GitHub repo
' (the repo must be public). Change xainjaya if your GitHub name or repo name is different.
function FeedBase() as string
    return "https://raw.githubusercontent.com/xainjaya/evil-frank-roku/main/feed/"
end function
