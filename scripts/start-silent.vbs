Option Explicit
Dim sh, fso, base, rc
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
base = fso.GetParentFolderName(WScript.ScriptFullName)
base = fso.GetParentFolderName(base)
sh.CurrentDirectory = base
Dim cmd
cmd = "node scripts\launch.mjs"
If WScript.Arguments.Count > 0 Then cmd = cmd & " --silent"
rc = sh.Run(cmd, 0, True)
If rc <> 0 Then MsgBox "GooseOps failed to start. Check Node.js and data\server.log.", 48, "GooseOps"
