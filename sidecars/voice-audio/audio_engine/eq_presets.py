"""Editable EQ preset loading and validation."""

import json
from dataclasses import dataclass
from pathlib import Path

from .equalizer import EQBand


PRESET_KEYS = ("storytelling", "affiliate_shorts")
DEFAULT_CONFIG = Path(__file__).with_name("eq_presets.json")


@dataclass(frozen=True)
class EQPreset:
    key: str
    name: str
    description: str
    bands: tuple[EQBand, ...]


def load_eq_presets(config_path: str | Path | None = None) -> dict[str, EQPreset]:
    path = Path(config_path) if config_path else DEFAULT_CONFIG
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except OSError as exc:
        raise OSError(f"Unable to read EQ preset config {path}: {exc}") from exc
    except json.JSONDecodeError as exc:
        raise ValueError(f"Invalid EQ preset JSON in {path}: {exc}") from exc
    if not isinstance(raw, dict):
        raise ValueError("EQ preset configuration must be a JSON object.")

    presets = {}
    for key in PRESET_KEYS:
        config = raw.get(key)
        if not isinstance(config, dict):
            raise ValueError(f"EQ preset configuration is missing {key!r}.")
        raw_bands = config.get("bands")
        if not isinstance(raw_bands, list) or not raw_bands:
            raise ValueError(f"EQ preset {key!r} must contain a non-empty bands list.")
        try:
            bands = tuple(
                EQBand(
                    filter_type=band["filter_type"],
                    frequency_hz=float(band["frequency_hz"]),
                    gain_db=float(band["gain_db"]),
                    q=float(band.get("q", 1.0)),
                    slope=float(band.get("slope", 1.0)),
                )
                for band in raw_bands
            )
        except (KeyError, TypeError, ValueError) as exc:
            raise ValueError(f"Invalid EQ band in preset {key!r}: {exc}") from exc
        presets[key] = EQPreset(
            key=key,
            name=str(config.get("name", key)),
            description=str(config.get("description", "")),
            bands=bands,
        )
    return presets


def preset_to_dict(preset: EQPreset) -> dict:
    return {
        "key": preset.key,
        "name": preset.name,
        "description": preset.description,
        "bands": [
            {
                "filter_type": band.filter_type,
                "frequency_hz": band.frequency_hz,
                "gain_db": band.gain_db,
                "q": band.q,
                "slope": band.slope,
            }
            for band in preset.bands
        ],
    }
