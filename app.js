/**
 * app.js
 * Core logic for fetching genomic data from NCBI APIs and updating the DOM dynamically.
 */

const NCBI_BASE_URL = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils';

// DOM Elements
const searchForm = document.getElementById('search-form');
const geneInput = document.getElementById('gene-input');
const loader = document.getElementById('loader');
const errorMessage = document.getElementById('error-message');
const errorText = document.getElementById('error-text');
const resultsContainer = document.getElementById('results-container');
const heroSection = document.querySelector('.hero');

// Gene Profile Elements
const geneSymbolEl = document.getElementById('gene-symbol');
const geneNameEl = document.getElementById('gene-name');
const geneSummaryEl = document.getElementById('gene-summary');
const geneLocationEl = document.getElementById('gene-location');
const geneIdLink = document.getElementById('gene-id-link');
const geneBadges = document.getElementById('gene-badges');

// Mutations Elements
const mutationCount = document.getElementById('mutation-count');
const mutationsBody = document.getElementById('mutations-body');
const mutationsTable = document.getElementById('mutations-table');
const noMutations = document.getElementById('no-mutations');


// Event Listener for the Search Form
searchForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const query = geneInput.value.trim().toUpperCase();
    if (!query) return;

    resetUI();
    showLoader();
    heroSection.classList.add('compact'); // Shrink hero

    try {
        // Step 1: Search for the Gene ID based on the Symbol
        const geneId = await fetchGeneId(query);
        if (!geneId) {
            throw new Error(`Could not find a valid human gene for symbol: ${query}`);
        }

        // Step 2: Fetch Gene Data & Mutations Data in parallel
        const [geneData, mutationsData] = await Promise.all([
            fetchGeneSummary(geneId),
            fetchMutationsForGene(query, geneId)
        ]);

        // Step 3: Render Data to DOM
        renderGeneProfile(geneData, query);
        renderMutations(mutationsData);

        // Show Results
        hideLoader();
        resultsContainer.classList.remove('hidden');

    } catch (error) {
        console.error("Search Error:", error);
        hideLoader();
        let errorMsg = error.message;
        if (errorMsg === "Failed to fetch") {
            errorMsg = "Network error or NCBI Rate Limit reached. Please turn off Ad-blockers if present, or wait a moment and try again.";
        }
        showError(errorMsg);
    }
});


/**
 * Fetches the specific NCBI Gene ID for a given gene symbol.
 * Specifically targeting Human (Homo sapiens) to avoid massive generic queries.
 */
async function fetchGeneId(symbol) {
    // Esearch query for the Gene database
    const term = encodeURIComponent(`${symbol}[Gene Name] AND human[Organism]`);
    const url = `${NCBI_BASE_URL}/esearch.fcgi?db=gene&term=${term}&retmode=json&tool=gene_explorer_app&email=test@example.com`;

    const response = await fetch(url);
    if (!response.ok) throw new Error("Failed to connect to NCBI E-utilities.");

    const data = await response.json();
    const idList = data.esearchresult.idlist;

    if (idList && idList.length > 0) {
        return idList[0]; // Return the first/best matched ID
    }
    return null;
}

/**
 * Fetches the metadata (summary) for a specific Gene ID.
 */
async function fetchGeneSummary(geneId) {
    const url = `${NCBI_BASE_URL}/esummary.fcgi?db=gene&id=${geneId}&retmode=json&tool=gene_explorer_app&email=test@example.com`;

    const response = await fetch(url);
    if (!response.ok) throw new Error("Failed to fetch gene summary.");

    const data = await response.json();
    return data.result[geneId];
}

/**
 * Fetches known pathogenic variants from ClinVar related to this gene.
 * Esearch queries ClinVar, then Esummary fetches details for those variant IDs.
 */
async function fetchMutationsForGene(symbol, geneId) {
    // Search ClinVar for this gene id. Limit to 20 for performance in frontend.
    const term = encodeURIComponent(`${symbol}[gene]`);
    const searchUrl = `${NCBI_BASE_URL}/esearch.fcgi?db=clinvar&term=${term}&retmax=20&retmode=json&tool=gene_explorer_app&email=test@example.com`;

    const searchResp = await fetch(searchUrl);
    if (!searchResp.ok) return [];
    const searchData = await searchResp.json();

    const clinvarIds = searchData.esearchresult.idlist;
    if (!clinvarIds || clinvarIds.length === 0) return [];

    // Fetch summaries for these clinically significant variant IDs
    const idString = clinvarIds.join(',');
    const summaryUrl = `${NCBI_BASE_URL}/esummary.fcgi?db=clinvar&id=${idString}&retmode=json&tool=gene_explorer_app&email=test@example.com`;

    const summResp = await fetch(summaryUrl);
    if (!summResp.ok) return [];
    const summData = await summResp.json();

    const variants = [];
    clinvarIds.forEach(id => {
        if (summData.result && summData.result[id]) {
            variants.push(summData.result[id]);
        }
    });

    return variants;
}


/**
 * Renders Gene Profile data to the DOM.
 */
function renderGeneProfile(data, query) {
    // Symbols and names
    geneSymbolEl.textContent = data.name || query;
    geneNameEl.textContent = data.description || "Name not available";

    // Description: some genes have a 'summary', others don't. Fallback required.
    geneSummaryEl.textContent = data.summary || "No detailed summary available in NCBI for this gene.";

    // Location: maplocation or chromosome
    const location = data.maplocation || (data.chromosome ? `Chromosome ${data.chromosome}` : "Unknown location");
    geneLocationEl.textContent = location;

    // Link out
    geneIdLink.textContent = data.uid;
    geneIdLink.href = `https://www.ncbi.nlm.nih.gov/gene/${data.uid}`;

    // Badges
    geneBadges.innerHTML = ''; // Clear old badges
    if (data.organism && data.organism.scientificname) {
        addBadge(data.organism.scientificname, 'primary');
    }
    if (data.type) {
        addBadge(data.type, 'warning');
    }
}

/**
 * Creates and appends a badge to the gene header
 */
function addBadge(text, typeClass) {
    const span = document.createElement('span');
    span.className = `badge ${typeClass}`;
    span.textContent = text;
    geneBadges.appendChild(span);
}


/**
 * Renders ClinVar mutations to the table.
 */
function renderMutations(variants) {
    mutationsBody.innerHTML = ''; // Clear rows

    if (!variants || variants.length === 0) {
        mutationCount.textContent = "0 variants loaded";
        mutationsTable.classList.add('hidden');
        noMutations.classList.remove('hidden');
        return;
    }

    mutationCount.textContent = `${variants.length} recent variants loaded`;
    mutationsTable.classList.remove('hidden');
    noMutations.classList.add('hidden');

    variants.forEach(variant => {
        const tr = document.createElement('tr');

        // Variant Name / Title
        const tdId = document.createElement('td');
        tdId.innerHTML = `<strong>${variant.title || variant.uid}</strong><br><small style="color:var(--text-muted)">ClinVar ID: ${variant.uid}</small>`;

        // Clinical Significance
        const tdSig = document.createElement('td');
        // clinical_significance is sometimes an object or string depending on ClinVar XML structure
        const sigText = getClinicalSignificance(variant);
        const sigBadge = document.createElement('span');
        sigBadge.className = `badge ${getSignificanceClass(sigText)}`;
        sigBadge.textContent = sigText;
        tdSig.appendChild(sigBadge);

        // Phenotype / Trait set
        const tdPheno = document.createElement('td');
        tdPheno.textContent = getTraitNames(variant) || "Not specified";

        // References / PubMed
        const tdRefs = document.createElement('td');
        tdRefs.innerHTML = `<a href="https://www.ncbi.nlm.nih.gov/clinvar/variation/${variant.uid}/" class="link" target="_blank">View in ClinVar <i class="fa-solid fa-arrow-up-right-from-square" style="font-size:0.75rem;"></i></a>`;

        tr.appendChild(tdId);
        tr.appendChild(tdSig);
        tr.appendChild(tdPheno);
        tr.appendChild(tdRefs);

        mutationsBody.appendChild(tr);
    });
}

// Helpers for nested ClinVar JSON structures
function getClinicalSignificance(variant) {
    try {
        if (variant.clinical_significance && variant.clinical_significance.description) {
            return variant.clinical_significance.description;
        }
    } catch (e) { }
    return "Unknown";
}

function getSignificanceClass(sig) {
    const s = sig.toLowerCase();
    if (s.includes('pathogenic')) return 'danger';
    if (s.includes('benign')) return 'success';
    if (s.includes('uncertain') || s.includes('conflicting')) return 'warning';
    return 'primary';
}

function getTraitNames(variant) {
    try {
        if (variant.trait_set && variant.trait_set.length > 0) {
            // grab the trait names
            const traits = variant.trait_set.map(t => t.trait_name).filter(Boolean);
            return traits.join('; ');
        }
    } catch (e) { }
    return null;
}


// UI State Management Helpers
function resetUI() {
    resultsContainer.classList.add('hidden');
    errorMessage.classList.add('hidden');
}

function showLoader() {
    loader.classList.remove('hidden');
}

function hideLoader() {
    loader.classList.add('hidden');
}

function showError(msg) {
    errorText.textContent = msg;
    errorMessage.classList.remove('hidden');
}
