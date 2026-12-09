import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChatInputCommandInteraction,
  ComponentType,
  EmbedBuilder,
  MessageFlags,
  SlashCommandBuilder,
} from 'discord.js';
import {
  AlreadyLinkedError,
  type Service,
  findDiscordUser,
  getLink,
  removeLink,
  setLink,
} from '../../db/profiles.ts';
import {
  type LichessUser,
  bioContainsCode,
  fetchLichessUser,
  generateVerificationCode,
} from '../../functions/lichess.ts';

const VERIFY_TIMEOUT_MS = 10 * 60_000;
const LICHESS_SETTINGS_URL = 'https://lichess.org/account/profile';
const PROFILE_COLOR = 0x9b59b6;
const LICHESS_DOWN = "couldn't reach lichess right now, try again in a bit meow :(";
const EXPIRED = 'this link request expired meow. run `/profile link lichess` again';
// The rating categories shown by /profile view, in this order.
const PERFS = ['bullet', 'blitz', 'rapid', 'classical'] as const;

const data = new SlashCommandBuilder()
  .setName('profile')
  .setDescription('your accounts on other sites')
  .addSubcommandGroup((group) =>
    group
      .setName('link')
      .setDescription('link an account to your discord')
      .addSubcommand((sub) =>
        sub
          .setName('lichess')
          .setDescription('link your lichess account')
          .addStringOption((option) =>
            option.setName('username').setDescription('your lichess username').setRequired(true)
          )
      )
  )
  .addSubcommand((sub) =>
    sub
      .setName('view')
      .setDescription("see someone's linked accounts")
      .addUserOption((option) =>
        option.setName('user').setDescription('whose profile (default: yours)')
      )
  )
  .addSubcommand((sub) =>
    sub
      .setName('unlink')
      .setDescription('remove a linked account')
      .addStringOption((option) =>
        option
          .setName('service')
          .setDescription('which account to remove')
          .setRequired(true)
          .addChoices({ name: 'lichess', value: 'lichess' })
      )
  );

/** /profile link lichess <username>: prove you own the account with a code in your bio. */
async function linkLichess(interaction: ChatInputCommandInteraction) {
  const username = interaction.options.getString('username', true);
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  let lichessUser: LichessUser | null;
  try {
    lichessUser = await fetchLichessUser(username);
  } catch (error) {
    console.error('[profile] lichess lookup failed:', error);
    await interaction.editReply(LICHESS_DOWN);
    return;
  }

  if (!lichessUser) {
    await interaction.editReply(`there's no lichess user called **${username}** :(`);
    return;
  }

  const owner = findDiscordUser('lichess', lichessUser.id);
  if (owner === interaction.user.id) {
    await interaction.editReply(`you're already linked to **${lichessUser.username}** :3`);
    return;
  }
  if (owner) {
    await interaction.editReply(
      `**${lichessUser.username}** is already linked to someone else. if it's yours, ask them to \`/profile unlink\` it`
    );
    return;
  }

  // Only the real owner can edit this account's bio, so finding the code there proves it's theirs.
  const code = generateVerificationCode();
  const buttons = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId('verify').setLabel('verify').setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setLabel('open lichess settings')
      .setStyle(ButtonStyle.Link)
      .setURL(LICHESS_SETTINGS_URL)
  );
  const instructions = [
    `to prove **${lichessUser.username}** is yours:`,
    '1. open your lichess profile settings (button below)',
    `2. paste \`${code}\` anywhere in your **biography** and save`,
    '3. come back here and press **verify**',
    '',
    'this code expires in 10 minutes',
  ].join('\n');

  const message = await interaction.editReply({ content: instructions, components: [buttons] });

  // Listen for clicks on this one message's buttons for the next 10 minutes. The code
  // lives in this function, so nothing has to be stored anywhere while we wait.
  const collector = message.createMessageComponentCollector({
    componentType: ComponentType.Button,
    filter: (click) => click.user.id === interaction.user.id,
    time: VERIFY_TIMEOUT_MS,
  });

  // Shows a "try again" note under the instructions, unless the request expired
  // while we were checking (then the button is already gone, so say expired instead).
  const retry = (note: string) =>
    collector.ended
      ? { content: EXPIRED, components: [] }
      : { content: `${instructions}\n\n${note}`, components: [buttons] };

  // Nothing outside this listener catches its errors, and an uncaught one would crash
  // the whole bot, so every path (including failed Discord calls) is handled here.
  collector.on('collect', async (click) => {
    try {
      // Acknowledge the click right away (the 3-second rule applies to buttons too).
      await click.deferUpdate();

      const fresh = await fetchLichessUser(lichessUser.id);
      if (!fresh || !bioContainsCode(fresh, code)) {
        await click.editReply(
          retry(
            `❌ i don't see \`${code}\` in your bio yet. did you save it? wait a few seconds and press verify again`
          )
        );
        return;
      }

      setLink(interaction.user.id, 'lichess', fresh.id);
      collector.stop('linked');
      await click.editReply({
        content: `linked to **${fresh.username}** ✅ you can remove the code from your bio now :3`,
        components: [],
      });
    } catch (error) {
      if (error instanceof AlreadyLinkedError) {
        // Someone else finished linking this account while we were waiting.
        collector.stop('taken');
        await click
          .editReply({
            content: `**${lichessUser.username}** was just linked by someone else :(`,
            components: [],
          })
          .catch((editError: unknown) => console.error('[profile] edit failed:', editError));
        return;
      }
      console.error('[profile] verify failed:', error);
      await click
        .editReply(retry(LICHESS_DOWN))
        .catch((editError: unknown) => console.error('[profile] edit failed:', editError));
    }
  });

  collector.on('end', async (_clicks, reason) => {
    // 'time' means the 10 minutes ran out without a successful verify.
    if (reason === 'time') {
      await interaction
        .editReply({ content: EXPIRED, components: [] })
        .catch((error: unknown) => console.error('[profile] expire edit failed:', error));
    }
  });
}

/** "1807", or "1858?" for a provisional rating, or "-" if never played. */
function formatRating(perf: LichessUser['perfs'][(typeof PERFS)[number]]): string {
  if (!perf) return '-';
  return perf.prov ? `${perf.rating}?` : `${perf.rating}`;
}

/** /profile view [user]: show linked accounts with live ratings. */
async function view(interaction: ChatInputCommandInteraction) {
  const target = interaction.options.getUser('user') ?? interaction.user;
  const lichessId = getLink(target.id, 'lichess');

  if (!lichessId) {
    const who = target.id === interaction.user.id ? "you haven't" : `${target.username} hasn't`;
    await interaction.reply({
      content: `${who} linked any accounts yet. try \`/profile link lichess\``,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await interaction.deferReply();

  let lichessUser: LichessUser | null;
  try {
    lichessUser = await fetchLichessUser(lichessId);
  } catch (error) {
    console.error('[profile] lichess lookup failed:', error);
    await interaction.editReply(LICHESS_DOWN);
    return;
  }

  const embed = new EmbedBuilder()
    .setColor(PROFILE_COLOR)
    .setAuthor({ name: target.displayName, iconURL: target.displayAvatarURL() });

  if (!lichessUser) {
    // Linked, but the account was closed or renamed on Lichess since.
    embed.setDescription(`♟️ lichess: **${lichessId}** (account not found anymore)`);
  } else {
    embed
      .setTitle(`♟️ lichess: ${lichessUser.username}`)
      .setURL(lichessUser.url)
      .addFields(
        PERFS.map((perf) => ({
          name: perf,
          value: formatRating(lichessUser.perfs[perf]),
          inline: true,
        }))
      )
      .setFooter({ text: '? = provisional rating (not enough games yet)' });
  }

  await interaction.editReply({ embeds: [embed] });
}

/** /profile unlink <service> */
async function unlink(interaction: ChatInputCommandInteraction) {
  // The command only offers valid choices, so this is always a Service.
  const service = interaction.options.getString('service', true) as Service;
  const removed = removeLink(interaction.user.id, service);

  await interaction.reply({
    content: removed
      ? `unlinked your ${service} account 👋`
      : `you don't have a ${service} account linked`,
    flags: MessageFlags.Ephemeral,
  });
}

async function execute(interaction: ChatInputCommandInteraction) {
  // "link" is a group: /profile link lichess. The rest are plain subcommands.
  if (interaction.options.getSubcommandGroup() === 'link') {
    await linkLichess(interaction);
    return;
  }

  switch (interaction.options.getSubcommand()) {
    case 'view':
      await view(interaction);
      break;
    case 'unlink':
      await unlink(interaction);
      break;
  }
}

export { data, execute };
