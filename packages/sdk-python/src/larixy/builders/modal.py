# SPDX-License-Identifier: Apache-2.0
"""Modal (form) builders.

A modal is not attached to a message: it is sent as the response to an
interaction (a button press, a select choice). Its ``custom_id`` is 1-100
characters, its ``title`` at most 45, and it carries 1-5 top-level
components, each an action row holding exactly one text input (verified
against main ``a1257cc``). The text input itself carries its ``label``
(at most 45 characters); there is no label-wrapper component.

A modal submit arrives back as a new interaction of type MODAL_SUBMIT
whose ``data.components`` carries the entered values, in the same
action-row shape. A modal submit cannot itself be answered with
another modal.
"""

from __future__ import annotations

from typing import Any, Optional, Union

from ..types import ComponentType, TextInputStyle
from .components import ComponentBuilder


class TextInput(ComponentBuilder):
    """A text input (type 4), the field of a modal."""

    SHORT = TextInputStyle.SHORT
    PARAGRAPH = TextInputStyle.PARAGRAPH

    type = int(ComponentType.TEXT_INPUT)

    def __init__(
        self,
        custom_id: str,
        label: Optional[str] = None,
        *,
        style: Union[TextInputStyle, int] = TextInputStyle.SHORT,
        min_length: Optional[int] = None,
        max_length: Optional[int] = None,
        required: bool = True,
        value: Optional[str] = None,
        placeholder: Optional[str] = None,
    ) -> None:
        if not (1 <= len(custom_id) <= 100):
            raise ValueError("custom_id must be 1-100 characters")
        if label is not None and len(label) > 45:
            raise ValueError("Text input label must be at most 45 characters")
        if min_length is not None and not (0 <= min_length <= 4000):
            raise ValueError("min_length must be between 0 and 4000")
        if max_length is not None and not (1 <= max_length <= 4000):
            raise ValueError("max_length must be between 1 and 4000")
        if value is not None and len(value) > 4000:
            raise ValueError("A prefilled value must be at most 4000 characters")
        if placeholder is not None and len(placeholder) > 100:
            raise ValueError("Text input placeholder must be at most 100 characters")
        self.custom_id = custom_id
        self.style = TextInputStyle(style)
        self.label = label
        self.min_length = min_length
        self.max_length = max_length
        self.required = required
        self.value = value
        self.placeholder = placeholder

    def to_dict(self) -> dict[str, Any]:
        data: dict[str, Any] = {
            "type": self.type,
            "custom_id": self.custom_id,
            "style": int(self.style),
            "required": self.required,
        }
        if self.label is not None:
            data["label"] = self.label
        if self.min_length is not None:
            data["min_length"] = self.min_length
        if self.max_length is not None:
            data["max_length"] = self.max_length
        if self.value is not None:
            data["value"] = self.value
        if self.placeholder is not None:
            data["placeholder"] = self.placeholder
        return data


class ModalBuilder:
    """A modal form: ``custom_id``, ``title`` and 1-5 top-level components.

    Text inputs added with :meth:`add_text_input` are wrapped in their own
    action row, which is the only layout a modal accepts. Use
    :meth:`add_component` to pass a pre-built action row (as a builder or
    a raw dict) instead.
    """

    def __init__(self, custom_id: str, title: str) -> None:
        if not (1 <= len(custom_id) <= 100):
            raise ValueError("custom_id must be 1-100 characters")
        if len(title) > 45:
            raise ValueError("Modal title must be at most 45 characters")
        self.custom_id = custom_id
        self.title = title
        self._components: list[dict[str, Any]] = []

    def _append_component(self, component: dict[str, Any]) -> None:
        if len(self._components) >= 5:
            raise ValueError("A modal takes at most 5 top-level components")
        self._components.append(component)

    def add_text_input(self, text_input: TextInput) -> "ModalBuilder":
        row = {
            "type": int(ComponentType.ACTION_ROW),
            "components": [text_input.to_dict()],
        }
        self._append_component(row)
        return self

    def add_component(self, component: Union[ComponentBuilder, dict[str, Any]]) -> "ModalBuilder":
        self._append_component(
            component.to_dict() if isinstance(component, ComponentBuilder) else component
        )
        return self

    def to_dict(self) -> dict[str, Any]:
        if not (1 <= len(self._components) <= 5):
            raise ValueError("A modal takes between 1 and 5 top-level components")
        return {
            "custom_id": self.custom_id,
            "title": self.title,
            "components": list(self._components),
        }


def modal_to_json(modal: Union[ModalBuilder, dict[str, Any]]) -> dict[str, Any]:
    if isinstance(modal, ModalBuilder):
        return modal.to_dict()
    return modal
