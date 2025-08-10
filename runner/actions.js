// runner/actions.js
export async function runSteps(page, steps = [], logWriter = null) {
  for (const [i, step] of steps.entries()) {
    const label = `[step ${i+1}/${steps.length}] ${step.action}`;
    const info = (msg) => {
      const line = `${label}: ${msg}`;
      console.log(line);
      if (logWriter) logWriter(line + "\n");
    };

    switch (step.action) {
      case 'goto':
        info(`goto ${step.url}`);
        await page.goto(step.url, { waitUntil: step.waitUntil || 'networkidle' });
        break;
      case 'click':
        info(`click ${step.target}`);
        await locator(page, step).click({ timeout: step.timeout ?? 15000 });
        break;
      case 'fill':
        info(`fill ${step.target}`);
        await locator(page, step).fill(step.value ?? '');
        break;
      case 'check':
        info(`check ${step.target}`);
        await locator(page, step).check();
        break;
      case 'uncheck':
        info(`uncheck ${step.target}`);
        await locator(page, step).uncheck();
        break;
      case 'select':
        info(`select ${step.target} -> ${step.value}`);
        await locator(page, step).selectOption(step.value);
        break;
      case 'waitFor':
        info(`waitFor ${JSON.stringify(step.for)}`);
        await waitForThing(page, step.for);
        break;
      case 'assertVisible':
        info(`assert visible ${step.target}`);
        await locator(page, step).waitFor({ state: 'visible' });
        break;
      case 'press':
        info(`press ${step.key} on ${step.target ?? 'page'}`);
        if (step.target) { await locator(page, step).press(step.key); }
        else { await page.keyboard.press(step.key); }
        break;
      case 'screenshot':
        info(`screenshot -> ${step.path}`);
        await page.screenshot({ path: step.path, fullPage: !!step.fullPage });
        break;
      default:
        throw new Error(`Unknown action: ${step.action}`);
    }
  }
}

function locator(page, step) {
  const { by = 'role', target, options = {} } = step;
  switch (by) {
    case 'role': return page.getByRole(target, options);
    case 'label': return page.getByLabel(target, options);
    case 'text': return page.getByText(target, options);
    case 'testId': return page.getByTestId(target);
    case 'placeholder': return page.getByPlaceholder(target);
    case 'css': return page.locator(target);
    default: throw new Error(`Unknown locator type: ${by}`);
  }
}

async function waitForThing(page, spec) {
  if (spec.type === 'url') return page.waitForURL(spec.value, { timeout: spec.timeout ?? 15000 });
  if (spec.type === 'response') {
    await page.waitForResponse(r => {
      const ok = spec.ok === undefined ? true : r.ok() === !!spec.ok;
      return r.url().includes(spec.urlIncludes) && ok;
    }, { timeout: spec.timeout ?? 15000 });
    return;
  }
  if (spec.type === 'selector') return page.waitForSelector(spec.value, { timeout: spec.timeout ?? 15000 });
  throw new Error(`Unknown wait type: ${spec.type}`);
}
