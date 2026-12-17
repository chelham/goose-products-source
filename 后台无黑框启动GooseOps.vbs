Option Explicit
Dim sh, fso, baseDir, dataDir, port, url, silent, i, arg, cmdKill, cmdStart, rc

port = "3456"
url = "http://localhost:" & port

Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
baseDir = fso.GetParentFolderName(WScript.ScriptFullName)
dataDir = baseDir & "\data"

silent = False
For i = 0 To WScript.Arguments.Count - 1
  arg = LCase(Trim(WScript.Arguments(i)))
  If arg = "--silent" Or arg = "-s" Or arg = "--no-browser" Then
    silent = True
  End If
Next

' Verify Node.js is installed
rc = sh.Run("cmd /c where node >nul 2>nul", 0, True)
If rc <> 0 Then
  If Not silent Then
    MsgBox "Node.js not found! Please install Node.js from https://nodejs.org/ first.", vbCritical, "GooseOps 5.7"
  End If
  WScript.Quit 1
End If

If Not fso.FolderExists(dataDir) Then
  fso.CreateFolder dataDir
End If

sh.CurrentDirectory = baseDir

' Silently stop any old server on port 3456
cmdKill = "cmd /c for /f ""tokens=5"" %a in ('netstat -ano ^| findstr :" & port & " ^| findstr LISTENING') do taskkill /PID %a /F >nul 2>nul"
sh.Run cmdKill, 0, True
WScript.Sleep 600

' Launch Node server completely hidden (0 = vbHide, False = do not wait)
cmdStart = "cmd /c ""cd /d """ & baseDir & """ && node server\index.mjs >> data\server.log 2>&1"""
sh.Run cmdStart, 0, False

If Not silent Then
  ' Wait briefly for port to listen, then open browser
  Dim ready, tries, chk
  ready = False
  For tries = 1 To 12
    WScript.Sleep 400
    chk = sh.Run("cmd /c netstat -ano | findstr :" & port & " | findstr LISTENING >nul 2>nul", 0, True)
    If chk = 0 Then
      ready = True
      Exit For
    End If
  Next
  sh.Run url, 1, False
End If
