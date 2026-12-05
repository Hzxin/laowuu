"""Render LaoWu's original short, pitched cat calls. No recordings are required."""
import math
import struct
import wave
from pathlib import Path

RATE = 24000
OUT = Path(__file__).resolve().parents[1] / "assets" / "sounds"
# Each syllable has a duration, starting pitch, crest, and release pitch in Hz.
SCORES = {
    "command": [(0.22, 400, 595, 380)],
    "commandLoud": [(0.31, 440, 665, 315)],
    "mail": [(0.13, 470, 620, 540), (0.21, 535, 730, 555)],
    "notification": [(0.16, 365, 485, 345), (0.17, 375, 500, 365), (0.23, 370, 490, 315)],
    "done": [(0.14, 455, 570, 540), (0.27, 560, 705, 660)],
    "meet": [(0.27, 320, 390, 265), (0.18, 310, 380, 250)],
}

def syllable(seconds, low, peak, end):
    phase = 0
    for i in range(round(RATE * seconds)):
        x = i / (RATE * seconds)
        pitch = low + (end-low)*x + (peak-(low+end)/2)*math.sin(math.pi*x)
        phase += math.tau*pitch/RATE
        # A changing vowel and a soft attack give the calls a nasal, toy-cat voice.
        vowel = 1050 - 410*x
        voice = 0
        for h in range(1, 8):
            resonance = math.exp(-((h*pitch-vowel)/340)**2)
            voice += (0.68/h + 0.28*resonance/h**0.4)*math.sin(h*phase)
        envelope = math.sin(math.pi*min(1, x))**0.82
        yield int(10000*math.tanh(voice)*envelope)

for name, score in SCORES.items():
    samples = []
    for segment in score:
        if samples:
            samples.extend([0]*int(.065*RATE))
        samples.extend(syllable(*segment))
    with wave.open(str(OUT / (name + ".wav")), "wb") as out:
        out.setparams((1, 2, RATE, 0, "NONE", ""))
        out.writeframes(struct.pack("<%dh" % len(samples), *samples))
