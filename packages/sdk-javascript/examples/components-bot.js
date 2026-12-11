// SPDX-License-Identifier: Apache-2.0
//
// Components + modals demo:
//
//   !encuesta  -> posts a message with a button
//   button     -> opens a modal asking for a name and a comment
//   submit     -> the bot answers with an ephemeral confirmation
//
//   LARIXY_BOT_TOKEN=... node examples/components-bot.js
//
import {
	ActionRowBuilder,
	ButtonBuilder,
	ButtonStyles,
	Client,
	ModalBuilder,
	TextInputBuilder,
	TextInputStyles,
} from '../src/index.js';

const client = new Client({token: process.env.LARIXY_BOT_TOKEN});

client.on('ready', () => {
	console.log(`Connected as ${client.user?.username}`);
});

client.on('messageCreate', async (message) => {
	if (message.authorId === client.user?.id) {
		return;
	}
	if (message.content === '!encuesta') {
		const row = new ActionRowBuilder().addComponents(
			new ButtonBuilder()
				.setCustomId('encuesta:abrir')
				.setLabel('Responder la encuesta')
				.setStyle(ButtonStyles.Primary),
		);
		await message.reply({content: '¿Tienes un minuto para una encuesta?', components: [row]});
	}
});

client.on('interactionCreate', async (interaction) => {
	if (interaction.isButton() && interaction.customId === 'encuesta:abrir') {
		const modal = new ModalBuilder()
			.setCustomId('encuesta:enviar')
			.setTitle('Encuesta rápida')
			.addTextInputs(
				new TextInputBuilder()
					.setCustomId('nombre')
					.setLabel('Tu nombre')
					.setStyle(TextInputStyles.Short)
					.setRequired(true)
					.setMaxLength(50),
				new TextInputBuilder()
					.setCustomId('comentario')
					.setLabel('¿Qué mejorarías de Larixy?')
					.setStyle(TextInputStyles.Paragraph)
					.setRequired(false) // optional: may come back empty
					.setMaxLength(500),
			);
		await interaction.showModal(modal);
	}
});

client.on('modalSubmit', async (interaction) => {
	if (interaction.customId !== 'encuesta:enviar') {
		return;
	}
	const nombre = interaction.getTextInputValue('nombre');
	const comentario = interaction.getTextInputValue('comentario');
	const detalle = comentario ? ` Tu comentario: «${comentario}»` : ' Sin comentario, no pasa nada.';
	await interaction.reply({content: `¡Gracias, ${nombre}! Respuesta registrada.${detalle}`, ephemeral: true});
});

await client.login();
