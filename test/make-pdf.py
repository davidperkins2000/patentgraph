# Builds a synthetic (invented) patent-style PDF for testing. Not a real patent.
import sys
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas
from reportlab.lib.utils import simpleSplit

out = sys.argv[1]
doc = [
 ("T", "AUTOMATED PLANT WATERING SYSTEM"),
 ("H", "TECHNICAL FIELD"),
 ("P", "[0001] The present disclosure relates to irrigation systems, and more particularly to a controller-driven watering system for potted plants."),
 ("H", "BACKGROUND"),
 ("P", "[0002] Manual watering is time consuming and often results in over-watering. Known timers do not respond to soil conditions."),
 ("H", "BRIEF DESCRIPTION OF THE DRAWINGS"),
 ("P", "[0003] FIG. 1 is a block diagram of a watering system according to an embodiment."),
 ("P", "[0004] FIG. 2 is a perspective view of a pot assembly of the system of FIG. 1."),
 ("P", "[0005] FIGS. 3A-3B illustrate a flow chart of a watering method."),
 ("H", "DETAILED DESCRIPTION"),
 ("P", "[0006] Referring to FIG. 1, a watering system 10 includes a controller 12, a water reservoir 14, a pump 16 and a moisture sensor 18. The controller 12 is coupled to the pump 16 and the moisture sensor 18."),
 ("P", "[0007] The controller 12 comprises a processor 20, a memory 22 and a wireless transceiver 24. The processor 20 executes instructions stored in the memory 22. The wireless transceiver 24 communicates with a mobile device 26 over a network 28."),
 ("P", "[0008] The pump 16 draws water from the water reservoir 14 and delivers it through a hose 30 to a pot assembly 32. In FIG. 2, the pot assembly 32 includes a pot 34 and a drip emitter 36 mounted on the pot 34. The moisture sensor 18 is inserted into soil 38 of the pot 34."),
 ("P", "[0009] The memory 22 stores a watering schedule 40. When the moisture sensor 18 detects a moisture level below about 30 %, the controller 12 activates the pump 16 for 5 seconds. The hose 30 has a length of 2 m."),
 ("P", "[0010] In one example, the mobile device 26 receives an alert from the wireless transceiver 24. A battery 42 supplies power to the controller 12. The soil 38 may be replaced by a gel 36 in another embodiment."),
 ("P", "[0011] Referring to FIGS. 3A and 3B, the method begins when the moisture sensor 18 reports a reading to the processor 20."),
 ("H", "WHAT IS CLAIMED IS:"),
 ("P", "1. A watering system comprising: a controller; a pump coupled to the controller; a moisture sensor coupled to the controller; and a water reservoir, wherein the controller is configured to activate the pump when the moisture sensor detects a moisture level below a threshold."),
 ("P", "2. The watering system of claim 1, wherein the controller comprises a processor, a memory and a wireless transceiver."),
 ("P", "3. The watering system of claim 2, wherein the wireless transceiver communicates with a mobile device."),
 ("P", "4. A method of watering a plant, the method comprising: sensing a moisture level with a moisture sensor; and activating a pump of the watering system of claim 1 in response to the moisture level."),
]
c = canvas.Canvas(out, pagesize=A4)
W, H = A4
y = H - 60
def newpage():
    global y
    c.setFont("Helvetica", 8); c.drawString(W/2-60, 30, "Automated Plant Watering System"); c.showPage(); y = H - 60
for kind, text in doc:
    if kind == "T": c.setFont("Helvetica-Bold", 16)
    elif kind == "H": c.setFont("Helvetica-Bold", 11); y -= 8
    else: c.setFont("Helvetica", 10)
    lines = simpleSplit(text, c._fontname, c._fontsize, W - 120)
    if y - len(lines)*14 < 60: newpage(); c.setFont("Helvetica-Bold" if kind in "TH" else "Helvetica", 11 if kind=="H" else 10)
    for ln in lines:
        c.drawString(60, y, ln); y -= 14
    y -= 6 if kind == "P" else 4
c.setFont("Helvetica", 8); c.drawString(W/2-60, 30, "Automated Plant Watering System"); c.save()
