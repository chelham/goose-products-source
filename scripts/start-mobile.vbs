Option Explicit
Dim sh, fso, base, rc
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
base = fso.GetParentFolderName(WScript.ScriptFullName)
base = fso.GetParentFolderName(base)
sh.CurrentDirectory = base
Dim file, i, f, url
If sh.Run("cmd /d /c where node >nul 2>nul", 0, True) <> 0 Then
  MsgBox "Node.js 20+ required.", 16, "GooseOps"
  WScript.Quit 1
End If
If Not fso.FolderExists("data") Then fso.CreateFolder "data"
file = "data\tunnel-url.txt"
rc = sh.Run("node scripts\start-mobile-tunnel.mjs --stop", 0, True)
If rc <> 0 Then
  MsgBox "Cannot initialize tunnel. Check Node.js.", 16, "GooseOps"
  WScript.Quit 1
End If
sh.Run "cmd /d /c node scripts\start-mobile-tunnel.mjs --daemon > data\tunnel.log 2>&1", 0, False
For i = 1 To 180
  WScript.Sleep 500
  If fso.FileExists(file) Then
    On Error Resume Next
    url = ""
    Set f = fso.OpenTextFile(file, 1, False)
    url = Trim(f.ReadLine)
    f.Close
    On Error GoTo 0
    If Left(url,8) = "https://" Then
      MsgBox "HTTPS verified from this PC" & vbCrLf & url & vbCrLf & "Local passcode: see MOBILE_PASSCODE in .env. Do not share the file.", 64, "GooseOps"
      WScript.Quit 0
    End If
  End If
Next
MsgBox "HTTPS not verified yet. Check data\tunnel.log or the dashboard.", 48, "GooseOps"
