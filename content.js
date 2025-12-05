let isCrawlerActive = false;

// selectors
const SELECTORS = {
    companyCard: '.lf-item-container.listing-preview',
    companyLink: 'a.lf-item-alternate',
    nextPage: '.job-manager-pagination .next',
    companyNameList: '.listing-preview-title',

    // detail page
    applyButtonDetail: 'li.lmb-calltoaction a[href*="networking/?id="]',
    companyNameDetail: 'h1.case27-primary-text',

    // application page (modal)
    finalApplyButton: '#saveInfo',
    modalContent: '.modal-content'
};

// logger helper
function log(msg, data = null) {
    const timestamp = new Date().toLocaleTimeString();
    const prefix = `[TalentCrawler ${timestamp}]`;
    if (data) {
        console.log(`${prefix} ${msg}`, data);
    } else {
        console.log(`${prefix} ${msg}`);
    }
}

// initialize
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.action === 'init_crawler') {
        isCrawlerActive = true;
        log('received init_crawler command.');
        startCrawling();
    } else if (message.action === 'page_loaded') {
        if (isCrawlerActive) {
            log('page loaded event. waiting for content...');
            setTimeout(continueCrawling, 2000);
        }
    }
});

// listen for clear session command
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.action === 'clear_session') {
        sessionStorage.clear();
        log('session storage cleared.');
    }
});

chrome.storage.local.get(['crawlerStatus'], (result) => {
    if (result.crawlerStatus === 'Running') {
        isCrawlerActive = true;
        log('resuming crawler from storage status.');
        setTimeout(continueCrawling, 2000);
    }
});

async function startCrawling() {
    log('starting crawler execution...');
    processCurrentPage();
}

async function continueCrawling() {
    processCurrentPage();
}

function processCurrentPage() {
    const url = window.location.href;
    log(`processing page: ${url}`);

    // 1. check for modal (application page) - priority
    if (document.querySelector(SELECTORS.finalApplyButton)) {
        log('state detected: application modal/page');
        processApplicationPage();
        return;
    }

    // 2. check for detail page
    if (document.querySelector(SELECTORS.companyNameDetail)) {
        log('state detected: detail page');
        processDetailPage();
        return;
    }

    // 3. check for list page
    if (document.querySelector(SELECTORS.companyCard)) {
        log('state detected: list page');
        processListPage();
        return;
    }

    log('unknown page state. waiting 2s...');
    setTimeout(() => {
        if (document.querySelector(SELECTORS.finalApplyButton)) {
            processApplicationPage();
        } else if (document.querySelector(SELECTORS.companyNameDetail)) {
            processDetailPage();
        } else if (document.querySelector(SELECTORS.companyCard)) {
            processListPage();
        } else {
            log('still unknown. attempting to go back to list as fallback.');
            goBack();
        }
    }, 2000);
}

async function processListPage() {
    const companies = document.querySelectorAll(SELECTORS.companyCard);
    log(`found ${companies.length} companies on this list page.`);

    chrome.storage.local.get(['appliedCompanies'], async (result) => {
        const applied = result.appliedCompanies || {};
        let targetLink = null;

        for (const company of companies) {
            const nameElement = company.querySelector(SELECTORS.companyNameList);
            const linkElement = company.querySelector('a');

            if (!nameElement || !linkElement) continue;

            const name = nameElement.innerText.trim();
            const link = linkElement.href;

            if (applied[name]) {
                // visual feedback for user
                company.style.opacity = '0.6';
                company.style.border = '2px solid #4CAF50';

                if (!company.querySelector('.crawler-applied-badge')) {
                    const badge = document.createElement('div');
                    badge.className = 'crawler-applied-badge';
                    badge.innerText = '✅ JÁ ENVIADO';
                    badge.style.cssText = 'position: absolute; top: 10px; right: 10px; background: #4CAF50; color: white; padding: 4px 8px; border-radius: 4px; font-size: 12px; font-weight: bold; z-index: 100;';

                    // ensure relative positioning for absolute child
                    if (getComputedStyle(company).position === 'static') {
                        company.style.position = 'relative';
                    }
                    company.appendChild(badge);
                }
            } else {
                // found a target!
                if (!targetLink) {
                    log(`found unvisited company: "${name}".`);
                    targetLink = link;
                }
            }
        }

        if (targetLink) {
            log(`navigating to target: ${targetLink}`);
            // small delay to let user see the badges if they are watching
            setTimeout(() => {
                window.location.href = targetLink;
            }, 1000);
        } else {
            log('all companies on this page visited. checking next page...');
            const nextLink = document.querySelector('a[rel="next"]') || document.querySelector('.job-manager-pagination .next');

            if (nextLink) {
                log('clicking next page...');
                nextLink.click();
            } else {
                log('no more pages found. stopping.');
                chrome.runtime.sendMessage({ action: 'stop_crawler' }).catch(() => { });
                alert('Crawler finished! Todas as empresas verificadas.');
            }
        }
    });
}

async function processDetailPage() {
    const companyName = document.querySelector(SELECTORS.companyNameDetail)?.innerText.trim() || document.title;
    log(`processing detail page for: "${companyName}"`);

    chrome.storage.local.get(['appliedCompanies'], async (result) => {
        const applied = result.appliedCompanies || {};

        // 1. check if permanently applied
        if (applied[companyName]) {
            log(`already applied to ${companyName} (checked storage). going back.`);
            goBack();
            return;
        }

        // 2. check if we already attempted this session (loop prevention with retry)
        const attemptKey = `attempted_${companyName}`;
        let attempts = parseInt(sessionStorage.getItem(attemptKey) || '0');

        // wait for the button to appear
        const applyBtn = await waitForElement(SELECTORS.applyButtonDetail, 3000);

        if (applyBtn) {
            log('found "Enviar candidatura espontânea" button.');
            const targetUrl = applyBtn.href;
            log(`target url: ${targetUrl}`);

            if (attempts >= 3) {
                log(`warning: failed to navigate/apply to ${companyName} after ${attempts} attempts. skipping.`);
                recordApplication(companyName); // mark as done to avoid infinite loop
                goBack();
                return;
            }

            // increment attempts
            attempts++;
            sessionStorage.setItem(attemptKey, attempts.toString());

            // store the company name so we know who we are applying to on the next page
            sessionStorage.setItem('current_target_company', companyName);

            log(`attempt ${attempts}/3 for ${companyName}...`);

            log('navigating to application page (forcing window.location)...');
            window.location.href = targetUrl;

        } else {
            log('apply button not found.');
            recordApplication(companyName); // skip
            goBack();
        }
    });
}

async function processApplicationPage() {
    log('processing application modal/page...');

    // we might need to get the company name again to record it
    // try to find it in the modal or fallback to document title/h1 if visible
    let companyName = "Unknown Company";
    const h1 = document.querySelector('h1.case27-primary-text');
    if (h1) {
        companyName = h1.innerText.trim();
    } else {
        // fallback: check session storage for the name we saved on the detail page
        const storedName = sessionStorage.getItem('current_target_company');
        if (storedName) {
            companyName = storedName;
            log(`retrieved company name from session: "${companyName}"`);
        }
    }

    const finalBtn = await waitForElement(SELECTORS.finalApplyButton, 5000);

    if (finalBtn) {
        log('found final "ENVIAR CANDIDATURA" button. clicking...');
        finalBtn.click();

        // now we record it as applied
        if (companyName !== "Unknown Company") {
            recordApplication(companyName);
            // clear the target so we don't reuse it incorrectly later (optional, but good practice)
            sessionStorage.removeItem('current_target_company');
        } else {
            // if we can't find the name, we might have an issue. 
            // but usually we are on the same page, so the h1 is there.
            log('warning: could not determine company name to record.');
        }

        log('clicked. waiting 3 seconds before returning...');
        setTimeout(() => {
            log('assuming success. going back to list (history -2).');
            window.history.go(-2);

            setTimeout(() => {
                log('history -2 didn\'t unload page? trying history.back()');
                window.history.back();
            }, 2000);
        }, 3000);

    } else {
        log('critical: final button #saveInfo not found after waiting.');
        window.history.back();
    }
}

function recordApplication(name) {
    chrome.storage.local.get(['appliedCompanies'], (result) => {
        const applied = result.appliedCompanies || {};
        applied[name] = new Date().toISOString();
        chrome.storage.local.set({ appliedCompanies: applied });
        log(`recorded application for: ${name}`);
    });
}

function goBack() {
    log('executing goBack()...');
    window.history.back();
    setTimeout(() => {
        log('fallback: back navigation seems stuck.');
    }, 3000);
}

function waitForElement(selector, timeout = 3000) {
    return new Promise((resolve) => {
        if (document.querySelector(selector)) {
            return resolve(document.querySelector(selector));
        }
        const observer = new MutationObserver((mutations) => {
            if (document.querySelector(selector)) {
                resolve(document.querySelector(selector));
                observer.disconnect();
            }
        });
        observer.observe(document.body, { childList: true, subtree: true });
        setTimeout(() => {
            observer.disconnect();
            resolve(null);
        }, timeout);
    });
}
