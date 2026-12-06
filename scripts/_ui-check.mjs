const list = await (await fetch('http://127.0.0.1:9244/json/list')).json();
const page = list.find((target) => target.type === 'page');
const socket = new WebSocket(page.webSocketDebuggerUrl);
let next = 0;
const pending = new Map();
socket.addEventListener('message', (event) => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    pending.get(message.id)(message);
    pending.delete(message.id);
  }
});
const send = (method, params = {}) =>
  new Promise((resolve) => {
    const id = ++next;
    pending.set(id, resolve);
    socket.send(JSON.stringify({ id, method, params }));
  });
await new Promise((resolve) => socket.addEventListener('open', resolve));
await send('Page.enable');
await send('Runtime.enable');
await send('Page.navigate', { url: 'http://localhost:8787/' });
await new Promise((resolve) => setTimeout(resolve, 2200));

const evaluate = async (expression) => {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  return result.result?.result?.value;
};

const shot = async (file) => {
  const png = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  if (png.result?.data) {
    const { writeFileSync } = await import('node:fs');
    writeFileSync(file, Buffer.from(png.result.data, 'base64'));
    return file;
  }
  return null;
};

console.log('LOGIN CARD ', await evaluate('Boolean(document.querySelector(".login"))'));
console.log('CHECKER    ', await evaluate('Boolean(document.querySelector(".checker"))'));
console.log('SAMPLE TEXT', await evaluate(`document.querySelector('.login__sample')?.innerText?.replace(/\\n/g, ' ')`));
console.log('SCREEN 1   ', await shot('C:/tmp/login.png'));

await evaluate(`[...document.querySelectorAll('.login button')].find((b) => /sample account/i.test(b.textContent))?.click()`);
await new Promise((resolve) => setTimeout(resolve, 900));
console.log('AFTER CLICK', 'login?', await evaluate('Boolean(document.querySelector(".login"))'), '| checker?', await evaluate('Boolean(document.querySelector(".checker"))'), '| who', await evaluate(`document.querySelector('.session__who')?.textContent`));

await evaluate(`[...document.querySelectorAll('button')].find((b) => /sample answer|supported rule/i.test(b.textContent))?.click()`);
await new Promise((resolve) => setTimeout(resolve, 400));
console.log('CHIPS      ', await evaluate(`[...document.querySelectorAll('.examples__row .example')].map((b) => b.textContent).join(' | ')`));
console.log('SCREEN 2   ', await shot('C:/tmp/logged-in.png'));

await evaluate(`[...document.querySelectorAll('button')].find((b) => /sign out/i.test(b.textContent))?.click()`);
await new Promise((resolve) => setTimeout(resolve, 700));
console.log('AFTER OUT  ', 'login?', await evaluate('Boolean(document.querySelector(".login"))'), '| checker?', await evaluate('Boolean(document.querySelector(".checker"))'));

socket.close();
