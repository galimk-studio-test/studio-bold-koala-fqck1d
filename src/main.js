import { connect } from '@here-io/studio';
import './styles.css';

/** @typedef {{ symbol: string, price: number, currency: string, source: string }} Quote */

const quoteElement = document.querySelector('#quote');
const refreshButton = document.querySelector('#refresh');
const panels = {
    loading: document.querySelector('#state-loading'),
    empty: document.querySelector('#state-empty'),
    error: document.querySelector('#state-error'),
    stale: document.querySelector('#state-stale'),
    data: document.querySelector('#state-data'),
};

let lastContextTicker = null;

function showState(state) {
    for (const [name, panel] of Object.entries(panels)) {
        panel.classList.toggle('is-visible', name === state);
    }
}

/** @param {unknown} value @returns {Quote} */
function sanitizeQuote(value) {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        throw Object.assign(new Error('The quote response was invalid.'), { code: 'INVALID_QUOTE_RESPONSE' });
    }

    const raw = /** @type {Record<string, unknown>} */ (value);
    const symbol = typeof raw.symbol === 'string' ? raw.symbol.trim() : '';
    const currency = typeof raw.currency === 'string' ? raw.currency.trim() : '';
    const source = typeof raw.source === 'string' ? raw.source.trim() : '';
    const price = raw.price;
    if (!symbol || !currency || !source || typeof price !== 'number' || !Number.isFinite(price)) {
        throw Object.assign(new Error('The quote response was invalid.'), { code: 'INVALID_QUOTE_RESPONSE' });
    }

    return { symbol, price, currency, source };
}

function getFriendlyError(error) {
    switch (error?.code) {
        case 'ERROR_STUDIO_CONNECTORS_UNAVAILABLE':
            return 'Open this widget in HERE Enterprise Browser to load a quote.';
        case 'ERROR_STUDIO_CONNECTORS_NOT_ENABLED':
            return 'This widget is not set up to use connectors. Try again later.';
        case 'ERROR_STUDIO_CONNECTOR_NOT_ASSIGNED':
            return "You don't have access to the quote connector.";
        case 'ERROR_STUDIO_CONNECTOR_USER_NOT_AUTHORIZED':
            return 'Connect the quote connector in Manage Connectors, then try again.';
        case 'ERROR_STUDIO_CONNECTOR_RESPONSE_TOO_LARGE':
            return 'The quote response was too large. Try again later.';
        case 'ERROR_STUDIO_CONNECTOR_NOT_FOUND':
            return 'The quote connector is unavailable. Try again later.';
        case 'INVALID_QUOTE_RESPONSE':
            return 'The quote could not be read. Please try again.';
        default:
            return 'Unable to load the quote right now. Please try again.';
    }
}

function broadcastInstrument() {
    if (typeof window.fdc3 === 'undefined') return;
    try {
        window.fdc3.broadcast({ type: 'fdc3.instrument', id: { ticker: 'MSFT' } });
    } catch {
        // Quote refresh remains usable if the interop broker is unavailable.
    }
}

function initFdc3() {
    if (typeof window.fdc3 === 'undefined') return;
    try {
        window.fdc3.addContextListener('fdc3.instrument', (context) => {
            try {
                const incoming = context?.id?.ticker;
                if (typeof incoming !== 'string' || !incoming.trim()) return;
                const ticker = incoming.trim().toUpperCase();
                if (ticker === lastContextTicker) return;
                lastContextTicker = ticker;
                // This quote tile is intentionally fixed to MSFT; acknowledge other context without changing its query.
                if (ticker !== 'MSFT') panels.empty.textContent = 'This quote widget is configured for MSFT.';
            } catch {
                // Ignore malformed external context.
            }
        });
    } catch {
        // The widget works without FDC3 context listeners.
    }
}

async function refreshQuote() {
    quoteElement.textContent = '';
    quoteElement.removeAttribute('data-error-code');
    refreshButton.disabled = true;
    showState('loading');
    broadcastInstrument();

    try {
        const connectors = await connect();
        const available = await connectors.list();
        const connector = available.find((item) => item.name === 'HERE Studio Connector' && item.kind === 'rest');
        if (!connector) {
            throw Object.assign(new Error('Quote connector unavailable.'), { code: 'ERROR_STUDIO_CONNECTOR_NOT_FOUND' });
        }

        const response = await connectors.fetch(connector.connectorId, 'quote', { query: { symbol: 'MSFT' } });
        if (!response.ok) {
            throw Object.assign(new Error('Quote request failed.'), { code: `HTTP_${response.status}` });
        }

        const quote = sanitizeQuote(await response.json());
        quoteElement.textContent = `${quote.symbol} ${String(quote.price)} ${quote.currency} ${quote.source}`;
        showState('data');
    } catch (error) {
        const friendlyMessage = getFriendlyError(error);
        quoteElement.textContent = friendlyMessage;
        quoteElement.setAttribute('data-error-code', String(error?.code ?? 'UNKNOWN_ERROR'));
        panels.error.textContent = friendlyMessage;
        showState('error');
    } finally {
        refreshButton.disabled = false;
    }
}

refreshButton.addEventListener('click', refreshQuote);
initFdc3();
showState('empty');

// Re-apply computed theme colors when either platform or operating-system theme changes.
function applyThemeColors() {
    const styles = getComputedStyle(document.documentElement);
    quoteElement.style.color = styles.getPropertyValue('--color-text').trim();
    quoteElement.style.borderColor = styles.getPropertyValue('--color-border').trim();
}

applyThemeColors();
const colorScheme = window.matchMedia('(prefers-color-scheme: dark)');
colorScheme.addEventListener('change', applyThemeColors);
const themeObserver = new MutationObserver(applyThemeColors);
themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
