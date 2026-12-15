"""
Icônes Android de MedaCash mobile à partir du logo (client/src/ui/img/logo-mark.png).
Fond blanc, logo centré dans la zone visible des icônes adaptatives (Android 8+)
et icônes classiques carrée / ronde pour les appareils plus anciens.
Exécution : python mobile/tools/generate-icons.py  (Pillow requis).
"""
import os
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
LOGO = os.path.join(HERE, "..", "..", "client", "src", "ui", "img", "logo-mark.png")
RES = os.path.join(HERE, "..", "android", "app", "src", "main", "res")
# dossier -> (icône classique, premier plan adaptatif) en pixels
SIZES = {"mdpi": (48, 108), "hdpi": (72, 162), "xhdpi": (96, 216), "xxhdpi": (144, 324), "xxxhdpi": (192, 432)}

logo = Image.open(LOGO).convert("RGBA")


def place(size, frac):
    """Logo centré, sa plus grande dimension = frac * size."""
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    w, h = logo.size
    s = frac * size / max(w, h)
    lg = logo.resize((max(1, round(w * s)), max(1, round(h * s))), Image.LANCZOS)
    canvas.alpha_composite(lg, ((size - lg.width) // 2, (size - lg.height) // 2))
    return canvas


for d, (legacy, fg) in SIZES.items():
    out = os.path.join(RES, "mipmap-" + d)
    # Premier plan adaptatif : zone sûre = 66/108 du carré.
    place(fg, 0.56).save(os.path.join(out, "ic_launcher_foreground.png"))
    # Classique : carré arrondi blanc.
    sq = Image.new("RGBA", (legacy, legacy), (0, 0, 0, 0))
    m = Image.new("L", (legacy, legacy), 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, legacy - 1, legacy - 1], radius=legacy // 6, fill=255)
    sq.paste(Image.new("RGBA", (legacy, legacy), (255, 255, 255, 255)), (0, 0), m)
    sq.alpha_composite(place(legacy, 0.78))
    sq.save(os.path.join(out, "ic_launcher.png"))
    # Rond.
    rd = Image.new("RGBA", (legacy, legacy), (0, 0, 0, 0))
    m = Image.new("L", (legacy, legacy), 0)
    ImageDraw.Draw(m).ellipse([0, 0, legacy - 1, legacy - 1], fill=255)
    rd.paste(Image.new("RGBA", (legacy, legacy), (255, 255, 255, 255)), (0, 0), m)
    rd.alpha_composite(place(legacy, 0.70))
    rd.save(os.path.join(out, "ic_launcher_round.png"))
print("icônes générées")

# Écran de lancement : fond blanc, logo au centre (mêmes tailles que les fichiers existants).
for root, _dirs, names in os.walk(RES):
    if "splash.png" in names:
        p = os.path.join(root, "splash.png")
        w, h = Image.open(p).size
        sp = Image.new("RGBA", (w, h), (255, 255, 255, 255))
        lg = place(min(w, h), 0.42)
        sp.alpha_composite(lg, ((w - lg.width) // 2, (h - lg.height) // 2))
        sp.convert("RGB").save(p)
print("écrans de lancement générés")
