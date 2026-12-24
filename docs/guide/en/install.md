# Installing

You need Windows 10 or newer (64-bit). You do not need administrator rights.

## Download and install

1. Open the [releases page](https://github.com/Forsti37/OpenFootballAnalyzer/releases/latest).
2. Under "Assets", download the file `OpenFootballAnalyzer-….msi`.
3. If OFA is already running, close it first.
4. Open the file. OFA starts by itself after installation and is then in the Start menu and on the
   desktop.

## Windows warns about the program

OFA is not digitally signed yet. Windows therefore does not know the publisher and shows "Windows
protected your PC". This is how you continue:

1. Check that you got the file from the page above.
2. Click **More info**, then **Run anyway**.

Your browser may also warn you during the download. Choose to keep the file.

If you want to be sure, compare the checksum. GitHub shows it next to the file as `sha256:…`. This
line in PowerShell must print the same number (upper or lower case does not matter):

```powershell
Get-FileHash "$HOME\Downloads\OpenFootballAnalyzer-*.msi"
```

## Updates

OFA asks GitHub for a new version at start-up and once a day, downloads it in the background and
installs it **when you close OFA**. None of this happens during a recording.

Under **Settings → Updates** you can switch this off, or check yourself with **Check now**.

## Uninstalling

In the Windows settings under **Apps**. Your projects, settings and library are kept.

[Back to the overview](README.md)
