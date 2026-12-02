"""
The game's colours: one place for make_decks.py (which writes them into src/decks.ts) and make_art.py (which paints
the icons and animations with them). Fire and neon on black: Party burns amber to chilli red, Date Night glows pink
to neon rose. Each heat has a bright face and a darker shade for edges and embers.
"""

MODES = ["Party", "Date Night"]
HEATS = ["Mild", "Medium", "Hot"]

# HEAT[mode][heat] = (face, shade)
HEAT = [
    [("#FFB020", "#9A5A00"), ("#FF6A10", "#A03000"), ("#FF2030", "#900818")],
    [("#FFA0D8", "#A04880"), ("#FF50B0", "#A01868"), ("#FF1A78", "#900838")],
]

# Colours every screen shares.
FLAME_CORE = "#FFF4C0"  # the white-hot centre of a flame or spark
EMBER = "#FF4A10"
FUSE = "#7A4020"  # the unburnt fuse
GOLD = "#FFD040"  # an honest answer, and whose turn it is
