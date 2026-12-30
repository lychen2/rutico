!include "StrFunc.nsh"
!ifdef BUILD_UNINSTALLER
  ${UnStrRep}
  !define T3StrRep '${UnStrRep}'
!else
  ${StrRep}
  !define T3StrRep '${StrRep}'
  Var t3AppWasRunning
!endif

!macro customAppRunningMessages
  !ifndef BUILD_UNINSTALLER
    StrCpy $t3AppWasRunning 1
  !endif
  Push $0
  Push $1
  ${If} $IsPowerShellAvailable == 0
    System::Call 'kernel32::SetEnvironmentVariable(t "T3CODE_INSTALL_DIR", t "$INSTDIR")'
    nsExec::ExecToStack /TIMEOUT=${POWERSHELL_TIMEOUT_MS} `"$PowerShellPath" -NoProfile -NonInteractive -C "Get-CimInstance -ClassName Win32_Process | Where-Object { $$_.ExecutablePath -and [IO.Path]::GetDirectoryName($$_.ExecutablePath) -eq $$env:T3CODE_INSTALL_DIR } | ForEach-Object { [IO.Path]::GetFileNameWithoutExtension($$_.ExecutablePath) } | Where-Object { $$_ -in 'Muteki', 'Muteki (Beta)', 'Muteki (Nightly)', 'Rutico', 'Rutico (Beta)', 'Rutico (Nightly)', 'T3 Code (Alpha)', 'T3 Code (Beta)', 'T3 Code (Nightly)' } | Select-Object -First 1 | ForEach-Object { [Console]::Write($$_) }"`
    Pop $0
    Pop $1
    System::Call 'kernel32::SetEnvironmentVariable(t "T3CODE_INSTALL_DIR", p 0)'
    ${If} $0 == 0
      ${If} $1 == "Muteki"
      ${OrIf} $1 == "Muteki (Beta)"
      ${OrIf} $1 == "Muteki (Nightly)"
      ${OrIf} $1 == "Rutico"
      ${OrIf} $1 == "Rutico (Beta)"
      ${OrIf} $1 == "Rutico (Nightly)"
      ${OrIf} $1 == "T3 Code (Alpha)"
      ${OrIf} $1 == "T3 Code (Beta)"
      ${OrIf} $1 == "T3 Code (Nightly)"
        ${T3StrRep} $appRunningMessage $appRunningMessage "${PRODUCT_NAME}" $1
        ${T3StrRep} $appClosingMessage $appClosingMessage "${PRODUCT_NAME}" $1
        ${T3StrRep} $appCannotBeClosedMessage $appCannotBeClosedMessage "${PRODUCT_NAME}" $1
      ${EndIf}
    ${EndIf}
  ${EndIf}
  Pop $1
  Pop $0
!macroend

!macro customInstall
  !ifndef DO_NOT_CREATE_START_MENU_SHORTCUT
    ${IfNot} ${FileExists} "$newStartMenuLink"
      !insertmacro createMenuDirectory
      CreateShortCut "$newStartMenuLink" "$appExe" "" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
      ClearErrors
      WinShell::SetLnkAUMI "$newStartMenuLink" "${APP_ID}"
    ${EndIf}
  !endif
  # The template relaunches after a silent install only with --force-run, which WinGet does not pass.
  ${If} ${Silent}
  ${AndIfNot} ${isForceRun}
  ${AndIf} $t3AppWasRunning == 1
    HideWindow
    ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" ""
  ${EndIf}
  ; Register external Muteki (and legacy Rutico) pairing protocols in HKCU.
  WriteRegStr HKCU "Software\Classes\muteki" "" "URL:Muteki Protocol"
  WriteRegStr HKCU "Software\Classes\muteki" "URL Protocol" ""
  WriteRegStr HKCU "Software\Classes\muteki\DefaultIcon" "" '$\"$appExe$\",0'
  WriteRegStr HKCU "Software\Classes\muteki\shell\open\command" "" '$\"$appExe$\" $\"%1$\"'
  WriteRegStr HKCU "Software\Classes\rutico" "" "URL:Rutico Protocol"
  WriteRegStr HKCU "Software\Classes\rutico" "URL Protocol" ""
  WriteRegStr HKCU "Software\Classes\rutico\DefaultIcon" "" '$\"$appExe$\",0'
  WriteRegStr HKCU "Software\Classes\rutico\shell\open\command" "" '$\"$appExe$\" $\"%1$\"'
  ${If} "${PRODUCT_NAME}" == "Muteki (Nightly)"
  ${OrIf} "${PRODUCT_NAME}" == "Rutico (Nightly)"
    WriteRegStr HKCU "Software\Classes\muteki-preview" "" "URL:Muteki Preview Protocol"
    WriteRegStr HKCU "Software\Classes\muteki-preview" "URL Protocol" ""
    WriteRegStr HKCU "Software\Classes\muteki-preview\DefaultIcon" "" '$\"$appExe$\",0'
    WriteRegStr HKCU "Software\Classes\muteki-preview\shell\open\command" "" '$\"$appExe$\" $\"%1$\"'
    WriteRegStr HKCU "Software\Classes\rutico-preview" "" "URL:Rutico Preview Protocol"
    WriteRegStr HKCU "Software\Classes\rutico-preview" "URL Protocol" ""
    WriteRegStr HKCU "Software\Classes\rutico-preview\DefaultIcon" "" '$\"$appExe$\",0'
    WriteRegStr HKCU "Software\Classes\rutico-preview\shell\open\command" "" '$\"$appExe$\" $\"%1$\"'
  ${EndIf}
!macroend

!macro customUnInstall
  Push $0
  Push $1
  StrCpy $1 '$\"$INSTDIR\${APP_EXECUTABLE_FILENAME}$\" $\"%1$\"'
  ReadRegStr $0 HKCU "Software\Classes\muteki\shell\open\command" ""
  ${If} $0 == $1
    DeleteRegKey HKCU "Software\Classes\muteki"
  ${EndIf}
  ReadRegStr $0 HKCU "Software\Classes\muteki-preview\shell\open\command" ""
  ${If} $0 == $1
    DeleteRegKey HKCU "Software\Classes\muteki-preview"
  ${EndIf}
  ReadRegStr $0 HKCU "Software\Classes\rutico\shell\open\command" ""
  ${If} $0 == $1
    DeleteRegKey HKCU "Software\Classes\rutico"
  ${EndIf}
  ReadRegStr $0 HKCU "Software\Classes\rutico-preview\shell\open\command" ""
  ${If} $0 == $1
    DeleteRegKey HKCU "Software\Classes\rutico-preview"
  ${EndIf}
  Pop $1
  Pop $0
!macroend
