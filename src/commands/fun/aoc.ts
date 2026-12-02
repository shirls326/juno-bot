import {
  ChatInputCommandInteraction,
  EmbedBuilder,
  MessageFlags,
  SlashCommandBuilder,
} from 'discord.js';
import {
  AOC_YEAR,
  CACHE_TTL_MS,
  AocSessionError,
  formatLeaderboard,
  getLeaderboard,
  isAocConfigured,
} from '../../functions/aoc.ts';

const AOC_GREEN = 0x009900;
const LEADERBOARD_URL = `https://adventofcode.com/${AOC_YEAR}/leaderboard/private`;
const NOT_SET_UP = "advent of code isn't set up yet meow :(";

const data = new SlashCommandBuilder()
  .setName('aoc')
  .setDescription(`Advent of Code ${AOC_YEAR}`)
  .addSubcommand((sub) => sub.setName('leaderboard').setDescription('see who has the most stars'))
  .addSubcommand((sub) =>
    sub.setName('join').setDescription('get the code to join the server leaderboard')
  );

async function showLeaderboard(interaction: ChatInputCommandInteraction) {
  if (!isAocConfigured()) {
    await interaction.reply({ content: NOT_SET_UP, flags: MessageFlags.Ephemeral });
    return;
  }

  // Fetching from AoC can take longer than Discord's 3-second reply window,
  // so acknowledge now ("Juno is thinking...") and fill in the reply after.
  await interaction.deferReply();

  try {
    const { data: leaderboard, fetchedAt } = await getLeaderboard();
    const minutesAgo = Math.floor((Date.now() - fetchedAt) / 60_000);
    const updated = minutesAgo === 0 ? 'updated just now' : `updated ${minutesAgo} min ago`;

    const embed = new EmbedBuilder()
      .setTitle(`Advent of Code ${AOC_YEAR} 🎄`)
      .setURL(LEADERBOARD_URL)
      .setColor(AOC_GREEN)
      .setDescription(formatLeaderboard(leaderboard))
      .setFooter({ text: `${updated} · refreshes every ${CACHE_TTL_MS / 60_000} min` });

    await interaction.editReply({ embeds: [embed] });
  } catch (error) {
    console.error('[aoc]', error);
    const message =
      error instanceof AocSessionError
        ? 'my advent of code login expired :( someone needs to refresh AOC_SESSION'
        : "couldn't reach advent of code right now, try again later :(";
    await interaction.editReply(message);
  }
}

async function showJoinCode(interaction: ChatInputCommandInteraction) {
  const joinCode = process.env['AOC_JOIN_CODE'];
  const content = joinCode
    ? `join the server leaderboard at <${LEADERBOARD_URL}> with code \`${joinCode}\` 🐈`
    : NOT_SET_UP;

  // Ephemeral: only the person who asked sees it, so the channel stays clean.
  await interaction.reply({ content, flags: MessageFlags.Ephemeral });
}

async function execute(interaction: ChatInputCommandInteraction) {
  switch (interaction.options.getSubcommand()) {
    case 'leaderboard':
      await showLeaderboard(interaction);
      break;
    case 'join':
      await showJoinCode(interaction);
      break;
  }
}

export { data, execute };
