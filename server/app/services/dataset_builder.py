"""Dataset plan + builder.

Writes images + captions to:
  datasets/<CharacterName>/Dataset/<triggerWord>_dataset/
and zips to:
    datasets/<CharacterName>/zip/<triggerWord>_dataset.zip
"""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

from ..config import get_settings
from ..models.character import (
    CharacterDatasetPlan,
    CharacterInput,
    CharacterTrainingPlan,
    DatasetShot,
)


DATASET_SHOT_BLUEPRINTS: list[dict[str, str]] = [
    {
        "id": "hero-front",
        "category": "hero",
        "label": "Hero Front",
        "framing": "clean front-facing half-body hero frame",
        "intent": "establish the signature identity, styling, and proportions",
    },
    {
        "id": "portrait-soft",
        "category": "portrait",
        "label": "Portrait Soft Light",
        "framing": "tight portrait with flattering soft light",
        "intent": "capture facial structure, skin detail, and eye shape",
    },
    {
        "id": "portrait-profile",
        "category": "portrait",
        "label": "Three-Quarter Profile",
        "framing": "three-quarter profile portrait",
        "intent": "capture profile silhouette and nose, jaw, and hairline continuity",
    },
    {
        "id": "waist-up-neutral",
        "category": "waist-up",
        "label": "Waist-Up Neutral",
        "framing": "waist-up editorial frame",
        "intent": "lock in torso proportions, posture, and wardrobe fit",
    },
    {
        "id": "full-body-front",
        "category": "full-body",
        "label": "Full Body Front",
        "framing": "full-body standing frame",
        "intent": "capture whole-body proportions and silhouette",
    },
    {
        "id": "full-body-turn",
        "category": "full-body",
        "label": "Full Body Turn",
        "framing": "full-body walking or turning frame",
        "intent": "capture movement posture and garment behavior",
    },
    {
        "id": "expression-smile",
        "category": "expression",
        "label": "Expression Smile",
        "framing": "portrait with a natural smile",
        "intent": "capture a positive expression without losing identity consistency",
    },
    {
        "id": "expression-serious",
        "category": "expression",
        "label": "Expression Serious",
        "framing": "portrait with composed serious energy",
        "intent": "capture neutral or serious expression range for training variety",
    },
    {
        "id": "motion-candid",
        "category": "motion",
        "label": "Candid Motion",
        "framing": "mid-motion candid frame",
        "intent": "capture believable motion blur boundaries and anatomy",
    },
    {
        "id": "detail-hands",
        "category": "detail",
        "label": "Hands and Accessories",
        "framing": "detail crop showing hands and accessories",
        "intent": "teach accessory details and hand consistency",
    },
    {
        "id": "detail-hair",
        "category": "detail",
        "label": "Hair Detail",
        "framing": "close crop focused on hair texture and hairline",
        "intent": "teach hair shape, texture, and signature styling",
    },
    {
        "id": "environment-signature",
        "category": "environment",
        "label": "Signature Environment",
        "framing": "hero frame in a signature environment",
        "intent": "tie the character identity to a repeatable environment and mood",
    },
]


def sanitize_trigger_word(value: str) -> str:
    cleaned = re.sub(r"[^a-z0-9_-]", "-", value.lower())
    cleaned = re.sub(r"-+", "-", cleaned).strip("-")
    return cleaned or "subject"


def sanitize_folder_name(value: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9_-]", "_", value.strip())
    return cleaned or "Character"


def build_shot_prompt(char: CharacterInput, blueprint: dict[str, str]) -> str:
    parts = [
        f"Character: {char.name}",
        f"Trigger token: {sanitize_trigger_word(char.triggerWord)}",
        f"Concept: {char.concept}",
        f"Visual style: {char.visualStyle}",
        f"Shot goal: {blueprint['intent']}",
        f"Framing: {blueprint['framing']}",
        f"Target aspect ratio: {char.targetAspectRatio}",
    ]
    if char.mustInclude:
        parts.append("Must include: " + ", ".join(char.mustInclude))
    if char.avoid:
        parts.append("Avoid: " + ", ".join(char.avoid))
    return ". ".join(parts) + "."


def build_dataset_plan(char: CharacterInput) -> CharacterDatasetPlan:
    trigger = sanitize_trigger_word(char.triggerWord)
    shots = [
        DatasetShot(
            id=b["id"],
            category=b["category"],
            label=b["label"],
            framing=b["framing"],
            intent=b["intent"],
            basePrompt=build_shot_prompt(char, b),
        )
        for b in DATASET_SHOT_BLUEPRINTS
    ]
    return CharacterDatasetPlan(
        characterName=char.name,
        triggerWord=trigger,
        targetAspectRatio=char.targetAspectRatio or "3:4",
        shots=shots,
    )


def build_training_plan(char: CharacterInput) -> CharacterTrainingPlan:
    trigger = sanitize_trigger_word(char.triggerWord)
    repeats = 12 if len(DATASET_SHOT_BLUEPRINTS) >= 12 else 16
    default_base = (
        "fal-ai/flux-lora-fast-training"
        if char.loraKind == "image"
        else "fal-ai/wan-lora-training"
    )
    return CharacterTrainingPlan(
        baseModel=char.preferredBaseModel or default_base,
        triggerWord=trigger,
        captionStrategy=(
            f"Prefix every caption with {trigger}, then describe wardrobe, pose, "
            "camera framing, lighting, and environment precisely."
        ),
        recommendedRepeats=repeats,
        recommendedResolution="1024x1024 or 1024x1536 depending on dominant framing",
        notes=[
            "Keep identity-critical shots clean before adding stylized environments.",
            "Include a balanced spread of close, medium, and full-body framing.",
            "Avoid duplicate outfits or backgrounds dominating the dataset.",
            "Use the same trigger word consistently across captions and inference prompts.",
        ],
    )


def dataset_paths(char: CharacterInput) -> tuple[Path, Path]:
    settings = get_settings()
    trigger = sanitize_trigger_word(char.triggerWord)
    char_dir = settings.datasets_dir / sanitize_folder_name(char.name)
    dataset_root = char_dir / "Dataset"
    dataset_folder = dataset_root / f"{trigger}_dataset"
    return char_dir, dataset_folder


def ensure_dataset_dirs(char: CharacterInput) -> Path:
    char_dir, dataset_folder = dataset_paths(char)
    dataset_folder.mkdir(parents=True, exist_ok=True)
    return dataset_folder


def zip_path_for(char: CharacterInput) -> Path:
    settings = get_settings()
    trigger = sanitize_trigger_word(char.triggerWord)
    return (
        settings.datasets_dir
        / sanitize_folder_name(char.name)
        / "zip"
        / f"{trigger}_dataset.zip"
    )
