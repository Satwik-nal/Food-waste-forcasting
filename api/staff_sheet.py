"""Kitchen ingredient sheet generator using editable placeholder recipe assumptions."""

MENU_TYPES = ["Biryani", "Dal-Rice", "Chapati-Curry", "Special"]

# ASSUMPTIONS: placeholder per-meal raw ingredient weights (in kg) and per-menu multipliers.
# Replace with your canteen's actual recipes before operational use.
ASSUMPTIONS = {
    "base_kg_per_meal": {
        "rice": 0.15,
        "dal": 0.06,
        "vegetables": 0.12,
        "oil": 0.015,
        "flour": 0.08,
    },
    "menu_multipliers": {
        "Biryani": {
            "rice": 1.35,
            "dal": 0.40,
            "vegetables": 1.00,
            "oil": 1.30,
            "flour": 0.00,
        },
        "Dal-Rice": {
            "rice": 1.15,
            "dal": 1.35,
            "vegetables": 0.85,
            "oil": 0.90,
            "flour": 0.00,
        },
        "Chapati-Curry": {
            "rice": 0.45,
            "dal": 0.90,
            "vegetables": 1.25,
            "oil": 1.05,
            "flour": 1.40,
        },
        "Special": {
            "rice": 1.20,
            "dal": 1.00,
            "vegetables": 1.30,
            "oil": 1.25,
            "flour": 0.80,
        },
    },
    "assumptions_note": "Assumptions: editable, replace with your canteen's recipes",
}

_DISPLAY_NAMES = {
    "rice": "Rice",
    "dal": "Dal / Lentils",
    "vegetables": "Vegetables",
    "oil": "Cooking Oil",
    "flour": "Wheat Flour",
}


def staff_sheet(prep_quantity: int, menu_type: str) -> dict:
    """Compute ingredient quantities (kg) and WhatsApp-ready plain text for the kitchen."""
    if prep_quantity < 0:
        raise ValueError("prep_quantity must be >= 0.")
    if menu_type not in MENU_TYPES:
        raise ValueError(
            f"Unknown menu_type '{menu_type}'; expected one of {MENU_TYPES}."
        )

    base = ASSUMPTIONS["base_kg_per_meal"]
    multipliers = ASSUMPTIONS["menu_multipliers"][menu_type]

    items = []
    lines = [
        f"Kitchen Prep Sheet — {menu_type} ({int(prep_quantity)} meals)",
        "-" * 42,
    ]
    for key, base_kg in base.items():
        kg = round(float(prep_quantity) * float(base_kg) * float(multipliers[key]), 2)
        if kg > 0:
            label = _DISPLAY_NAMES[key]
            items.append({"ingredient": label, "kg": kg})
            lines.append(f"- {label}: {kg:.2f} kg")

    lines.append("-" * 42)
    lines.append(ASSUMPTIONS["assumptions_note"])

    return {
        "items": items,
        "plain_text": "\n".join(lines),
        "assumptions_note": ASSUMPTIONS["assumptions_note"],
    }
