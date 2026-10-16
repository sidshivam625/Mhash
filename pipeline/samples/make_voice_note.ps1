# Makes field_voice_note.wav: a short SPOKEN field report (Windows' built-in text-to-speech, 16 kHz mono) about the simulated flood
# incident, so the speech-to-text stage has real speech to transcribe. The words are fictional and say so in the file name's README.
#   powershell -ExecutionPolicy Bypass -File pipeline/samples/make_voice_note.ps1
Add-Type -AssemblyName System.Speech
$out = Join-Path $PSScriptRoot 'field_voice_note.wav'
$voice = New-Object System.Speech.Synthesis.SpeechSynthesizer
$voice.Rate = -1
$format = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
$voice.SetOutputToWaveFile($out, $format)
$voice.Speak('Field volunteer report, simulated. The link road to the highway is blocked by water near the embankment. The ferry ghat road is open. The Mainao river gauge river level is seven point one meters.')
$voice.Dispose()
Write-Host "wrote $out ($((Get-Item $out).Length) bytes)"
