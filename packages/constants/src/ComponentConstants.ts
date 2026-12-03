// SPDX-License-Identifier: AGPL-3.0-or-later

import type {ValueOf} from '@larixy/constants/src/ValueOf';

// Numeric values intentionally match Discord's message component model so bot
// developers can reuse their existing knowledge and payloads.
export const ComponentTypes = {
	ACTION_ROW: 1,
	BUTTON: 2,
	STRING_SELECT: 3,
	TEXT_INPUT: 4,
	TEXT_DISPLAY: 10,
	SEPARATOR: 14,
	CONTAINER: 17,
} as const;

export type ComponentType = ValueOf<typeof ComponentTypes>;

export const ButtonStyles = {
	PRIMARY: 1,
	SECONDARY: 2,
	SUCCESS: 3,
	DANGER: 4,
	LINK: 5,
} as const;

export type ButtonStyle = ValueOf<typeof ButtonStyles>;

export const SeparatorSpacing = {
	SMALL: 1,
	LARGE: 2,
} as const;

export type SeparatorSpacing = ValueOf<typeof SeparatorSpacing>;

export const COMPONENT_CUSTOM_ID_MIN_LENGTH = 1;
export const COMPONENT_CUSTOM_ID_MAX_LENGTH = 100;
export const COMPONENT_BUTTON_LABEL_MAX_LENGTH = 80;
export const COMPONENT_BUTTON_URL_MAX_LENGTH = 512;
export const COMPONENT_SELECT_MAX_OPTIONS = 25;
export const COMPONENT_SELECT_OPTION_LABEL_MAX_LENGTH = 100;
export const COMPONENT_SELECT_OPTION_VALUE_MAX_LENGTH = 100;
export const COMPONENT_SELECT_OPTION_DESCRIPTION_MAX_LENGTH = 100;
export const COMPONENT_SELECT_PLACEHOLDER_MAX_LENGTH = 150;
export const COMPONENT_SELECT_MAX_VALUES_LIMIT = 25;
export const COMPONENT_TEXT_DISPLAY_MAX_LENGTH = 4000;
// Text inputs only ever appear inside modals (see the modal schemas in
// packages/schema). A modal carries 1-5 action rows with exactly one text
// input per row.
export const COMPONENT_TEXT_INPUT_LABEL_MAX_LENGTH = 45;
export const COMPONENT_TEXT_INPUT_PLACEHOLDER_MAX_LENGTH = 100;
export const COMPONENT_TEXT_INPUT_VALUE_MAX_LENGTH = 4000;
export const MODAL_TITLE_MAX_LENGTH = 45;
export const MODAL_MAX_TEXT_INPUTS = 5;
export const MESSAGE_TEXT_DISPLAY_TOTAL_MAX_LENGTH = 4000;
export const ACTION_ROW_MAX_COMPONENTS = 5;
export const MAX_ACTION_ROWS_PER_MESSAGE = 5;
export const MAX_COMPONENTS_PER_MESSAGE = 40;
export const MAX_COMPONENT_DEPTH = 3;
export const MAX_COMPONENTS_JSON_BYTES = 32 * 1024;
// Reserved for native (system) features: third-party bots and webhooks may not
// use custom_ids with this prefix.
export const NATIVE_CUSTOM_ID_PREFIX = 'larixy:';
