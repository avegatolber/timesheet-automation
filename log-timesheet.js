import 'dotenv/config';
import { chromium } from 'playwright';
import config from './log-timesheet.config.js';

const LOGIN_URL = config.loginUrl ?? 'https://crm.tdtglobal.io/login/';

function normalizeText(value) {
  return String(value ?? '').trim();
}

function normalizeTimesheetEntry(entry, index) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
    throw new Error(`entries[${index}] must be an object.`);
  }

  const client = normalizeText(entry.client);
  const project = normalizeText(entry.project);
  const task = normalizeText(entry.task);
  const description = normalizeText(entry.description);
  const hours = normalizeText(entry.hours);

  if (!client || !project || !task || !description || !hours) {
    throw new Error(`entries[${index}] must include client, project, task, description, and hours.`);
  }

  return { client, description, hours, project, task };
}

const email = normalizeText(process.env.EMAIL);
const password = normalizeText(process.env.PASSWORD);
const headless = config.headless === true;
const slowMo = Number(config.slowMo ?? 0);
const keepOpen = config.keepOpen !== false;
const hourTargets = Array.isArray(config.entries) ? config.entries.map(normalizeTimesheetEntry) : [];

if (hourTargets.length === 0) {
  throw new Error('entries must contain at least one entry.');
}

if (!email || !password) {
  throw new Error('Missing EMAIL or PASSWORD in .env.');
}

function candidateLocators(page, field) {
  if (field === 'email') {
    return [
      () => page.locator('#username'),
      () => page.locator('input[name="username"]'),
      () => page.getByLabel(/email/i),
      () => page.locator('input[type="email"]'),
      () => page.locator('input[placeholder*="email" i]'),
      () => page.locator('input[autocomplete="username"]'),
      () => page.locator('input[autocomplete="email"]'),
    ];
  }

  return [
    () => page.locator('#password'),
    () => page.locator('input[name="password"]'),
    () => page.getByLabel(/password/i),
    () => page.locator('input[type="password"]'),
    () => page.locator('input[autocomplete="current-password"]'),
  ];
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function fillFirstVisible(page, field, value) {
  for (const getLocator of candidateLocators(page, field)) {
    const locator = getLocator();
    const count = await locator.count();
    if (!count) continue;

    const first = locator.first();
    if (await first.isVisible().catch(() => false)) {
      await first.fill(value);
      return first;
    }
  }

  throw new Error(
    `Could not find a visible field for ${field}. We need to adjust the login selectors.`
  );
}

async function clickSubmit(page) {
  const buttonCandidates = [
    page.locator('#kt_login_signin_submit'),
    page.locator('button[type="submit"]'),
    page.locator('input[type="submit"]'),
    page.getByRole('button', { name: /sign in|log in|login|entrar|acceder/i }),
  ];

  for (const locator of buttonCandidates) {
    if ((await locator.count()) === 0) continue;
    const first = locator.first();
    if (await first.isVisible().catch(() => false)) {
      await first.click();
      return;
    }
  }

  await page.keyboard.press('Enter');
}

async function waitForLoginSuccess(page, startUrl) {
  const successChecks = [
    async () => (await page.locator('input[type="password"]:visible').count()) === 0,
    async () =>
      await page.getByRole('link', { name: /logout|sign out/i })
        .first()
        .isVisible()
        .catch(() => false),
    async () =>
      await page.getByRole('button', { name: /logout|sign out/i })
        .first()
        .isVisible()
        .catch(() => false),
  ];

  const timeoutMs = 15_000;
  const start = Date.now();

  while (Date.now() - start < timeoutMs) {
    if (page.url() !== startUrl) return;

    for (const check of successChecks) {
      if (await check()) return;
    }

    await page.waitForTimeout(250);
  }

  throw new Error(
    'Could not confirm a logged-in session. If the login does not change the URL, provide the selector or the screen that confirms access.'
  );
}

async function getCurrentPageUrl(page) {
  const currentUrl = page.url();
  await page.waitForLoadState('domcontentloaded').catch(() => {});
  return currentUrl;
}

async function selectGroupedOption(page, containerSelector, resultsSelector, groupLabel, optionLabel) {
  await page.locator(containerSelector).click();
  await page.locator(resultsSelector).waitFor({ state: 'visible' });

  const groupLocator = page
    .locator(`${resultsSelector} li[role="group"]`)
    .filter({ has: page.locator('strong', { hasText: groupLabel }) });

  const optionLocator = groupLocator
    .locator('li[role="option"]')
    .filter({ hasText: new RegExp(`^${escapeRegex(optionLabel)}$`) });

  const option = optionLocator.first();
  await option.click();
}

async function selectExactSelect2Option(page, containerSelector, resultsSelector, optionLabel) {
  await page.locator(containerSelector).click();
  await page.locator(resultsSelector).waitFor({ state: 'visible' });

  const optionLocator = page
    .locator(`${resultsSelector} li[role="option"]`)
    .filter({ hasText: new RegExp(`^${escapeRegex(optionLabel)}$`) });

  await optionLocator.first().click();
}

async function selectProjectAndTask(page, project, task) {
  await selectGroupedOption(
    page,
    '#select2-project_id-container',
    '#select2-project_id-results',
    project,
    task
  );
}

async function selectClient(page, client) {
  await selectExactSelect2Option(page, '#select2-client-container', '#select2-client-results', client);
}

async function fillDetail(page, text) {
  await page.locator('#detail').fill(text);
}

async function selectHours(page, hours) {
  await page.locator('#select2-minutes-container').click();
  await page.locator('#select2-minutes-results').waitFor({ state: 'visible' });

  const hourOption = page
    .locator('#select2-minutes-results li[role="option"]')
    .filter({ hasText: new RegExp(`^${escapeRegex(hours)}$`) });

  await hourOption.first().click();
}

async function clickLoadHours(page) {
  await page.locator('button[onclick="addHours()"]').click();
}

async function clickConfirmHours(page) {
  const confirmButton = page.locator('button[onclick="confirmHours()"]');
  await confirmButton.waitFor({ state: 'visible' });
  await confirmButton.waitFor({ state: 'attached' });

  const timeoutMs = 15_000;
  const start = Date.now();

  while (Date.now() - start < timeoutMs) {
    if (await confirmButton.isEnabled().catch(() => false)) {
      await confirmButton.click();
      return;
    }

    await page.waitForTimeout(250);
  }

  throw new Error('The Confirm hours button never became enabled.');
}

async function waitForFormReset(page) {
  await page.locator('#select2-project_id-container').waitFor({ state: 'visible' });
  await page.locator('#select2-minutes-container').waitFor({ state: 'visible' });
  await page.locator('#detail').waitFor({ state: 'visible' });

  const projectText = await page.locator('#select2-project_id-container').textContent().catch(() => '');
  const detailValue = await page.locator('#detail').inputValue().catch(() => '');
  const minutesText = await page.locator('#select2-minutes-container').textContent().catch(() => '');

  if (
    projectText?.includes('Seleccione') ||
    projectText?.includes('Seleccionar') ||
    detailValue === '' ||
    minutesText?.includes('Seleccione') ||
    minutesText?.includes('Seleccionar')
  ) {
    return;
  }

  return;
}

async function loadTimesheetEntry(page, entry) {
  await selectClient(page, entry.client);
  console.log(`Client selected: ${entry.client}`);
  await selectProjectAndTask(page, entry.project, entry.task);
  console.log(`Project selected: ${entry.project} -> ${entry.task}`);
  await fillDetail(page, entry.description);
  console.log(`Description entered: ${entry.description}`);
  await selectHours(page, entry.hours);
  console.log(`Hours selected: ${entry.hours}`);
  await clickLoadHours(page);
  console.log('Load button clicked.');
}

async function main() {
  const browser = await chromium.launch({
    headless,
    slowMo: Number.isFinite(slowMo) ? slowMo : 0,
  });

  try {
    const page = await browser.newPage();

    console.log(`Opening ${LOGIN_URL}`);
    await page.goto(LOGIN_URL, { waitUntil: 'domcontentloaded' });

    const startUrl = page.url();
    await fillFirstVisible(page, 'email', email);
    await fillFirstVisible(page, 'password', password);
    await clickSubmit(page);

    await waitForLoginSuccess(page, startUrl);

    const currentUrl = await getCurrentPageUrl(page);
    console.log(`Login completed. Current URL: ${currentUrl}`);

    if (currentUrl === 'https://crm.tdtglobal.io/admin/post/?func=getProyectITChartData') {
      console.log('Hours already loaded. Exiting without making changes.');
      return;
    }

    for (let index = 0; index < hourTargets.length; index += 1) {
      const entry = hourTargets[index];
      console.log(`Processing item ${index + 1} of ${hourTargets.length}: ${entry.project} -> ${entry.task}`);
      await loadTimesheetEntry(page, entry);
      if (index < hourTargets.length - 1) {
        await waitForFormReset(page);
      }
    }

    await clickConfirmHours(page);
    console.log('Confirm hours button clicked.');

    if (keepOpen) {
      console.log(
        'Browser left open for manual inspection. Close the window or press Ctrl+C when you are done.'
      );
      await new Promise(() => {});
    }
  } finally {
    if (!keepOpen) {
      await browser.close().catch(() => {});
    }
  }
}

main().catch(async (error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
