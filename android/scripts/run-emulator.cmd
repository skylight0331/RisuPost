@echo off
rem Boots the spike AVD headless. This PC has CPU virtualization disabled in
rem firmware, so the emulator has no hardware accelerator and must be forced
rem into software (TCG) emulation, which is very slow but works for smoke tests.
rem Usage: run-emulator.cmd [extra emulator args]
setlocal
set "ANDROID_SDK_ROOT=%LOCALAPPDATA%\Android\Sdk"
set "ANDROID_AVD_HOME=%~dp0..\.avd"
set "ANDROID_I_WANT_MY_TCG=yes"
"%ANDROID_SDK_ROOT%\emulator\emulator.exe" -avd pr_spike -no-window -no-audio -no-boot-anim -no-snapshot ^
  -accel off -gpu swiftshader_indirect -cores 6 -memory 3072 -port 5580 %* ^
  > "%ANDROID_AVD_HOME%\emulator.log" 2>&1
