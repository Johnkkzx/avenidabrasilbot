// Node.js ES modules — Avenida Brasil RP — composição única dos módulos.
// Todos os sistemas são carregados no boot; nenhum deles publica painéis sozinho.
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const projectRoot = path.dirname(fileURLToPath(import.meta.url));
process.chdir(projectRoot);
if (fs.existsSync('.env')) process.loadEnvFile('.env');
if (!process.env.DISCORD_TOKEN || /^(COLE|COLOQUE|YOUR|PASTE)/i.test(process.env.DISCORD_TOKEN.trim()) || !/^[0-9]{17,20}$/.test(process.env.GUILD_ID ?? '')) {
  console.error('Configuração ausente: defina DISCORD_TOKEN e GUILD_ID no .env ou nas variáveis de ambiente da VPS.');
  process.exit(78);
}

// Importar o núcleo inicia o login, mas os módulos são instalados sincronamente
// antes do evento ClientReady; assim os renderizadores do /painel já existem.
const { client, createTicket, getRuntimeConfig } = await import('./src/bot.mjs');
const getConfig = getRuntimeConfig;
const options = { guildId: process.env.GUILD_ID, getConfig, createTicket };

const [trap, community, organization, business, jobs, cityLogs, staffPoint] = await Promise.all([
  import('./src/anti-spam.mjs'), import('./src/communities.mjs'), import('./src/organizations.mjs'),
  import('./src/businesses.mjs'), import('./src/jobs.mjs'), import('./src/city-logs.mjs'), import('./src/staff-ponto.mjs')
]);

// Interações sempre carregadas. Os módulos leem a configuração atual a cada uso.
// O /painel é o único responsável por criar, editar, excluir e listar suas mensagens.
trap.installTrap(client, options);
community.installCommunities(client, options);
organization.installOrganizations(client, options);
business.installBusinesses(client, options);
jobs.installJobs(client, options);
cityLogs.installCityLogs(client, options);
staffPoint.installStaffPoint(client, options);

console.info('[Avenida Brasil] Módulos carregados. Publicação dos painéis exclusivamente pelo /painel.');
