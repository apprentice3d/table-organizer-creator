// The app shell: a tiny hash router (#/desk, #/tray, #/cup...) and the help dialog.
// Each page is a module with { title, subtitle, mount(root) }, and mount() returns a function that unmounts it.
import './css/main.css';
import * as desk from './pages/desk.js';
import * as connector from './pages/connector.js';
import { modulePage } from './pages/module.js';
import { importPanel } from './pages/custom.js';
import { mountPrinterDialog } from './ui/printer-settings.js';

const pages = {
    desk,
    tray: modulePage('tray', 'Tray', 'A catch-all tray, with dividers if you like, on its base'),
    cup: modulePage('cup', 'Pen cup', 'A tall cup with a heavy floor, square or filling its base'),
    dock: modulePage('dock', 'Phone dock', 'A phone on a backrest that slides in, with a cable channel'),
    tablet: modulePage('tablet', 'Tablet dock', 'The same dock, wider: a tablet or an e-reader'),
    card: modulePage('card', 'Card holder', 'A slot leaning back, for business cards or sticky notes'),
    gridfinity: modulePage('gridfinity', 'Gridfinity plate', 'A base with Gridfinity sockets for bins, or without: a plain base, room between modules'),
    custom: modulePage('custom', 'Custom model', 'Your own STL on a base that grows to carry it, with the holes to join the desk', {
        before: importPanel,
        blocked: (v) => (v.model ? null : 'No model yet: choose an STL file in the Import panel'),
    }),
    connector,
};
const root = document.getElementById('page');
let unmount = null;

function route() {
    let name = location.hash.replace(/^#\/?/, '') || 'desk';
    if (name === 'spacer') name = 'gridfinity'; // the Spacer is the Gridfinity plate with its sockets off
    const page = pages[name] ?? desk;
    unmount?.();
    for (const tab of document.querySelectorAll('#nav [data-page]')) {
        tab.setAttribute('aria-selected', String(tab.dataset.page === name));
    }
    document.getElementById('page-sub').textContent = page.subtitle;
    document.title = `${page.title} | Table Organizer Creator`;
    unmount = page.mount(root);
}

mountPrinterDialog();
window.addEventListener('hashchange', route);
route();

const help = document.getElementById('help-dialog');
document.getElementById('help').addEventListener('click', () => help.showModal());
help.querySelector('.help-close').addEventListener('click', () => help.close());
