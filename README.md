# Log Timesheet Automation

Minimal Playwright project for signing into the CRM and logging hours in order.

## Prerequisites

You need Node.js installed first.

Install pnpm the traditional way with npm:

```bash
npm install -g pnpm@latest-10
```

If you do not have Node.js yet, install the current LTS version from:

- https://nodejs.org/

Official pnpm installation guide:

- https://pnpm.io/installation

## Usage

```bash
pnpm install
pnpm exec playwright install chromium
```

## Configuration

Edit `log-timesheet.config.js` to change:

- `loginUrl`
- `headless`
- `slowMo`
- `keepOpen`
- `entries`

Store sensitive values in `.env`:

```bash
EMAIL=your-email@example.com
PASSWORD=your-password
```

Use `.env.example` as the template for new machines.

## `entries` format

Each item in the array is processed one by one in order.

> Fields `client`, `project`, and `task` must match the exact visible text in the web selects. The script selects them by exact name.

> If the login lands on `https://crm.tdtglobal.io/admin/post/?func=getProyectITChartData`, the script exits early because hours are already loaded.

```js
entries: [
  {
    project: "Metrics",
    task: "Desarrollo",
    description: "Desarrollo Frontend",
    client: "Ninguno",
    hours: "8 horas",
  },
];
```

Each entry is processed as follows:

1. Select `client`
2. Select `project`
3. Select `task`
4. Enter `description`
5. Select `hours`
6. Click `Load`
7. Click `Confirm hours`

## Run on Windows startup

If you want this to run automatically when Windows starts, use **Task Scheduler**.

The project already includes the startup script needed for this setup.

### Task Scheduler setup

1. Open **Task Scheduler**
2. Click **Create Task...**

### General tab

Configure the task like this:

- **Name**: `Log Timesheet`
- Select **Run only when user is logged on**
- Check **Run with highest privileges**

### Triggers tab

1. Click **New...**
2. Set **Begin the task** to **At log on**
3. Under **Settings**, choose **Specific user**
4. Select your Windows user
5. Click **OK**

### Actions tab

1. Click **New...**
2. Set **Action** to **Start a program**
3. In **Program/script**, select the startup `.bat` file included in this project
4. Click **OK**

### Conditions tab

- Uncheck **Start the task only if the computer is on AC power**

### Settings tab

The default settings are usually enough, but it is recommended to keep:

- **Allow task to be run on demand**

Then click **OK** to save the task.

## How it works

- The task runs when you **log into Windows**
- It does **not** run before login
- It only runs on **weekdays**

## Test the task

After creating it:

1. Open **Task Scheduler**
2. Find `Log Timesheet Automation`
3. Right-click the task
4. Click **Run**

If everything is configured correctly, the automation should start immediately.

You can also reboot the computer and log into your Windows account to confirm it runs automatically.

## Remove the scheduled task

To remove it manually:

1. Open **Task Scheduler**
2. Find `Log Timesheet Automation`
3. Right-click the task
4. Click **Delete**
