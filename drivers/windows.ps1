# Couch Remote — Windows driver.
# Runs once and stays open: reads one command per line on stdin ("<command> [value]"),
# answers with one line of JSON status on stdout.
$ErrorActionPreference = 'Stop'

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
  int _RegisterControlChangeNotify(); int _UnregisterControlChangeNotify(); int _GetChannelCount();
  int _SetMasterVolumeLevel();
  int SetMasterVolumeLevelScalar(float level, Guid eventContext);
  int _GetMasterVolumeLevel();
  int GetMasterVolumeLevelScalar(out float level);
  int _SetChannelVolumeLevel(); int _SetChannelVolumeLevelScalar(); int _GetChannelVolumeLevel(); int _GetChannelVolumeLevelScalar();
  int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, Guid eventContext);
  int GetMute(out bool mute);
}
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice { int Activate(ref Guid id, int clsCtx, int activationParams, out IAudioEndpointVolume endpoint); }
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator { int _EnumAudioEndpoints(); int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice device); }
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumerator { }

public static class CouchRemote {
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);

  public static void Press(byte vk) {
    keybd_event(vk, 0, 1, UIntPtr.Zero);       // KEYEVENTF_EXTENDEDKEY
    keybd_event(vk, 0, 1 | 2, UIntPtr.Zero);   // + KEYEVENTF_KEYUP
  }

  static IAudioEndpointVolume Endpoint() {
    var enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumerator());
    IMMDevice device;
    Marshal.ThrowExceptionForHR(enumerator.GetDefaultAudioEndpoint(0, 1, out device));
    IAudioEndpointVolume endpoint;
    var iid = typeof(IAudioEndpointVolume).GUID;
    Marshal.ThrowExceptionForHR(device.Activate(ref iid, 23, 0, out endpoint));
    return endpoint;
  }

  public static int GetVolume() { float v; Marshal.ThrowExceptionForHR(Endpoint().GetMasterVolumeLevelScalar(out v)); return (int)Math.Round(v * 100); }
  public static void SetVolume(int v) { Marshal.ThrowExceptionForHR(Endpoint().SetMasterVolumeLevelScalar(Math.Max(0, Math.Min(100, v)) / 100f, Guid.Empty)); }
  public static bool GetMute() { bool m; Marshal.ThrowExceptionForHR(Endpoint().GetMute(out m)); return m; }
  public static void SetMute(bool m) { Marshal.ThrowExceptionForHR(Endpoint().SetMute(m, Guid.Empty)); }
}
'@

function Status {
  try { $v = [CouchRemote]::GetVolume(); $m = [CouchRemote]::GetMute() } catch { $v = $null; $m = $null }
  @{ volume = $v; muted = $m; needsPermission = $false } | ConvertTo-Json -Compress
}

while ($null -ne ($line = [Console]::In.ReadLine())) {
  $parts = $line.Trim() -split '\s+'
  try {
    switch ($parts[0]) {
      'playpause' { [CouchRemote]::Press(0xB3) }
      'next'      { [CouchRemote]::Press(0xB0) }
      'prev'      { [CouchRemote]::Press(0xB1) }
      'back'      { [CouchRemote]::Press(0x25) }
      'forward'   { [CouchRemote]::Press(0x27) }
      'volup'     { [CouchRemote]::SetMute($false); [CouchRemote]::SetVolume([CouchRemote]::GetVolume() + 6) }
      'voldown'   { [CouchRemote]::SetVolume([CouchRemote]::GetVolume() - 6) }
      'volume'    { [CouchRemote]::SetMute($false); [CouchRemote]::SetVolume([int]$parts[1]) }
      'mute'      { [CouchRemote]::SetMute(-not [CouchRemote]::GetMute()) }
    }
    [Console]::Out.WriteLine((Status))
  } catch {
    [Console]::Out.WriteLine((@{ error = $_.Exception.Message } | ConvertTo-Json -Compress))
  }
  [Console]::Out.Flush()
}
