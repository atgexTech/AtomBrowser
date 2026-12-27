!macro customInstall
  ExecWait '"$SYSDIR\icacls.exe" "$INSTDIR" /grant *S-1-15-2-1:(OI)(CI)(RX) /T /C' $0
  StrCmp $0 0 atom_appcontainer_acl_done
  MessageBox MB_ICONSTOP|MB_OK "Windows не разрешила настроить безопасный запуск Atom Browser. Установите браузер в стандартную папку профиля пользователя и повторите установку."
  Abort
  atom_appcontainer_acl_done:
!macroend
