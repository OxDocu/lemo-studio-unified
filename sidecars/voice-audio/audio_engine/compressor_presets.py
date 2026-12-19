"""Loadable, configurable Compressor V1 preset settings."""

import json
from dataclasses import asdict, dataclass
from pathlib import Path


DEFAULT_CONFIG = Path(__file__).with_name("compressor_presets.json")
PRESET_KEYS = ("storytelling", "affiliate")


@dataclass(frozen=True)
class CompressorPreset:
    key: str
    name: str
    description: str
    threshold_dbfs: float
    ratio: float
    attack_ms: float
    release_ms: float
    makeup_db: float

    def parameters(self) -> dict[str, float]:
        return {
            "threshold_dbfs": self.threshold_dbfs,
            "ratio": self.ratio,
            "attack_ms": self.attack_ms,
            "release_ms": self.release_ms,
            "makeup_db": self.makeup_db,
        }


def load_compressor_presets(
    config_path: str | Path | None = None,
) -> dict[str, CompressorPreset]:
    path = Path(config_path) if config_path else DEFAULT_CONFIG
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except OSError as exc:
        raise OSError(f"Unable to read compressor preset config {path}: {exc}") from exc
    except json.JSONDecodeError as exc:
        raise ValueError(f"Invalid compressor preset JSON in {path}: {exc}") from exc
    if not isinstance(raw, dict):
        raise ValueError("Compressor preset configuration must be a JSON object.")

    presets = {}
    for key in PRESET_KEYS:
        config = raw.get(key)
        if not isinstance(config, dict):
            raise ValueError(f"Compressor preset configuration is missing {key!r}.")
        try:
            preset = CompressorPreset(
                key=key,
                name=str(config.get("name", key)),
                description=str(config.get("description", "")),
                threshold_dbfs=float(config["threshold_dbfs"]),
                ratio=float(config["ratio"]),
                attack_ms=float(config["attack_ms"]),
                release_ms=float(config["release_ms"]),
                makeup_db=float(config.get("makeup_db", 0.0)),
            )
        except (KeyError, TypeError, ValueError) as exc:
            raise ValueError(f"Invalid compressor preset {key!r}: {exc}") from exc
        presets[key] = preset
    return presets


def preset_to_dict(preset: CompressorPreset) -> dict:
    return asdict(preset)
