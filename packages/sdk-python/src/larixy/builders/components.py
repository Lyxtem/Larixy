# SPDX-License-Identifier: Apache-2.0
"""Message component builders (Components V2).

There is no equivalent module in the TypeScript SDK snapshot this package
was mirrored from — components shipped after it — so these builders follow
the component schema the Larixy API validates: a discriminated tree keyed
by the numeric ``type`` field. See NOTES.md for provenance and limits.

Classic mode: a message keeps ``content``/``embeds`` and its top-level
components may only be action rows (max 5). With the IS_COMPONENTS_V2
message flag, content lives entirely in the component tree (max 40
components total). Interactive components carry a ``custom_id`` of 1-100
characters, unique within the message.
"""

from __future__ import annotations

from typing import Any, Optional, Union

from ..types import ButtonStyle, ComponentType

ComponentLike = Union["ComponentBuilder", dict[str, Any]]


def component_to_json(component: ComponentLike) -> dict[str, Any]:
    if isinstance(component, ComponentBuilder):
        return component.to_dict()
    return component


def components_to_json(
    components: Optional[list[ComponentLike]],
) -> Optional[list[dict[str, Any]]]:
    if components is None:
        return None
    return [component_to_json(c) for c in components]


class ComponentBuilder:
    """Base class for every component builder."""

    type: int = 0

    def to_dict(self) -> dict[str, Any]:
        raise NotImplementedError


class Button(ComponentBuilder):
    """A button (type 2). Styles 1-4 require ``custom_id`` and fire an
    interaction; LINK requires ``url`` and never fires one."""

    type = int(ComponentType.BUTTON)

    def __init__(
        self,
        custom_id: Optional[str] = None,
        label: Optional[str] = None,
        style: Union[ButtonStyle, int] = ButtonStyle.PRIMARY,
        *,
        url: Optional[str] = None,
        emoji: Optional[dict[str, Any]] = None,
        disabled: bool = False,
    ) -> None:
        style = ButtonStyle(style)
        if style == ButtonStyle.LINK:
            if not url:
                raise ValueError("A link button requires a url")
            if custom_id is not None:
                raise ValueError("A link button cannot carry a custom_id")
        else:
            if not custom_id:
                raise ValueError("An interactive button requires a custom_id")
            if url is not None:
                raise ValueError("Only link buttons may carry a url")
        if label is not None and len(label) > 80:
            raise ValueError("Button label must be at most 80 characters")
        if custom_id is not None and not (1 <= len(custom_id) <= 100):
            raise ValueError("custom_id must be 1-100 characters")
        self.custom_id = custom_id
        self.label = label
        self.style = style
        self.url = url
        self.emoji = emoji
        self.disabled = disabled

    @classmethod
    def primary(cls, custom_id: str, label: str, **kwargs: Any) -> "Button":
        return cls(custom_id=custom_id, label=label, style=ButtonStyle.PRIMARY, **kwargs)

    @classmethod
    def secondary(cls, custom_id: str, label: str, **kwargs: Any) -> "Button":
        return cls(custom_id=custom_id, label=label, style=ButtonStyle.SECONDARY, **kwargs)

    @classmethod
    def success(cls, custom_id: str, label: str, **kwargs: Any) -> "Button":
        return cls(custom_id=custom_id, label=label, style=ButtonStyle.SUCCESS, **kwargs)

    @classmethod
    def danger(cls, custom_id: str, label: str, **kwargs: Any) -> "Button":
        return cls(custom_id=custom_id, label=label, style=ButtonStyle.DANGER, **kwargs)

    @classmethod
    def link(cls, url: str, label: str, **kwargs: Any) -> "Button":
        return cls(url=url, label=label, style=ButtonStyle.LINK, **kwargs)

    def to_dict(self) -> dict[str, Any]:
        data: dict[str, Any] = {"type": self.type, "style": int(self.style)}
        if self.custom_id is not None:
            data["custom_id"] = self.custom_id
        if self.label is not None:
            data["label"] = self.label
        if self.url is not None:
            data["url"] = self.url
        if self.emoji is not None:
            data["emoji"] = self.emoji
        if self.disabled:
            data["disabled"] = True
        return data


class SelectOption:
    """One option of a string select menu."""

    def __init__(
        self,
        label: str,
        value: str,
        *,
        description: Optional[str] = None,
        emoji: Optional[dict[str, Any]] = None,
        default: bool = False,
    ) -> None:
        if len(label) > 100 or len(value) > 100:
            raise ValueError("Select option label and value must be at most 100 characters")
        if description is not None and len(description) > 100:
            raise ValueError("Select option description must be at most 100 characters")
        self.label = label
        self.value = value
        self.description = description
        self.emoji = emoji
        self.default = default

    def to_dict(self) -> dict[str, Any]:
        data: dict[str, Any] = {"label": self.label, "value": self.value}
        if self.description is not None:
            data["description"] = self.description
        if self.emoji is not None:
            data["emoji"] = self.emoji
        if self.default:
            data["default"] = True
        return data


class StringSelect(ComponentBuilder):
    """A string select menu (type 3), with up to 25 options."""

    type = int(ComponentType.STRING_SELECT)

    def __init__(
        self,
        custom_id: str,
        options: list[Union[SelectOption, dict[str, Any]]],
        *,
        placeholder: Optional[str] = None,
        min_values: Optional[int] = None,
        max_values: Optional[int] = None,
        disabled: bool = False,
    ) -> None:
        if not (1 <= len(custom_id) <= 100):
            raise ValueError("custom_id must be 1-100 characters")
        if not (1 <= len(options) <= 25):
            raise ValueError("A string select takes 1-25 options")
        if placeholder is not None and len(placeholder) > 150:
            raise ValueError("Select placeholder must be at most 150 characters")
        self.custom_id = custom_id
        self.options = options
        self.placeholder = placeholder
        self.min_values = min_values
        self.max_values = max_values
        self.disabled = disabled

    def to_dict(self) -> dict[str, Any]:
        data: dict[str, Any] = {
            "type": self.type,
            "custom_id": self.custom_id,
            "options": [
                o.to_dict() if isinstance(o, SelectOption) else o for o in self.options
            ],
        }
        if self.placeholder is not None:
            data["placeholder"] = self.placeholder
        if self.min_values is not None:
            data["min_values"] = self.min_values
        if self.max_values is not None:
            data["max_values"] = self.max_values
        if self.disabled:
            data["disabled"] = True
        return data


class ActionRow(ComponentBuilder):
    """An action row (type 1): up to 5 buttons, or a single select menu.
    The two can't be mixed: a select menu is always alone in its row."""

    type = int(ComponentType.ACTION_ROW)

    def __init__(self, *components: ComponentLike) -> None:
        self.components: list[ComponentLike] = list(components)

    def add_component(self, component: ComponentLike) -> "ActionRow":
        self.components.append(component)
        return self

    def to_dict(self) -> dict[str, Any]:
        serialized = [component_to_json(c) for c in self.components]
        if len(serialized) > 5:
            raise ValueError("An action row holds at most 5 components")
        if len(serialized) > 1 and any(
            c.get("type") == int(ComponentType.STRING_SELECT) for c in serialized
        ):
            raise ValueError("A select menu must be the only component in its action row")
        return {
            "type": self.type,
            "components": serialized,
        }


class TextDisplay(ComponentBuilder):
    """A block of markdown text (type 10). The sum of every TextDisplay in
    one message is at most 4000 characters."""

    type = int(ComponentType.TEXT_DISPLAY)

    def __init__(self, content: str) -> None:
        self.content = content

    def to_dict(self) -> dict[str, Any]:
        return {"type": self.type, "content": self.content}


class Separator(ComponentBuilder):
    """A visual divider (type 14). ``spacing`` is 1 (small) or 2 (large)."""

    type = int(ComponentType.SEPARATOR)

    def __init__(self, *, divider: bool = True, spacing: int = 1) -> None:
        if spacing not in (1, 2):
            raise ValueError("Separator spacing must be 1 (small) or 2 (large)")
        self.divider = divider
        self.spacing = spacing

    def to_dict(self) -> dict[str, Any]:
        return {"type": self.type, "divider": self.divider, "spacing": self.spacing}


class Container(ComponentBuilder):
    """A container (type 17): groups 1 to 40 action rows, text displays
    and separators, optionally with an accent color. A container cannot
    contain another container."""

    type = int(ComponentType.CONTAINER)

    def __init__(
        self,
        *components: ComponentLike,
        accent_color: Optional[Union[int, str]] = None,
        spoiler: bool = False,
    ) -> None:
        self.components: list[ComponentLike] = list(components)
        if isinstance(accent_color, str):
            hex_value = accent_color.lstrip("#")
            accent_color = int(hex_value, 16)
        self.accent_color = accent_color
        self.spoiler = spoiler

    def add_component(self, component: ComponentLike) -> "Container":
        self.components.append(component)
        return self

    def to_dict(self) -> dict[str, Any]:
        data: dict[str, Any] = {
            "type": self.type,
            "components": [component_to_json(c) for c in self.components],
        }
        if self.accent_color is not None:
            data["accent_color"] = self.accent_color
        if self.spoiler:
            data["spoiler"] = True
        return data
