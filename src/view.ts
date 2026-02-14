import { ItemView, WorkspaceLeaf, Setting } from 'obsidian';
import ForceGraph from 'force-graph';

export const VIEW_TYPE_TAG_GRAPH = 'tagflow-graph-view';

// Shape drawing helpers for contribution types
function drawDiamond(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    ctx.lineTo(x + r, y);
    ctx.lineTo(x, y + r);
    ctx.lineTo(x - r, y);
    ctx.closePath();
    ctx.fill();
}

function drawSquare(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

function drawTriangle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    ctx.lineTo(x + r, y + r * 0.7);
    ctx.lineTo(x - r, y + r * 0.7);
    ctx.closePath();
    ctx.fill();
}

function drawHexagon(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
        const angle = (Math.PI / 3) * i - Math.PI / 2;
        const px = x + r * Math.cos(angle);
        const py = y + r * Math.sin(angle);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
}

// Map contribution type to shape (supports both EN and DE values)
const CONTRIB_SHAPES: Record<string, string> = {
    'empirical': 'circle',
    'empirisch': 'circle',
    'theoretical': 'triangle',
    'theoretisch': 'triangle',
    'survey': 'diamond',
    'benchmark': 'square',
    'tool': 'hexagon',
    'framework': 'hexagon'
};

// Link type constants for differential forces
const LINK_TYPE_DOMAIN = 'domain';
const LINK_TYPE_PRIMARY = 'primary';  // primary entity tags -> medium-strong
const LINK_TYPE_ENTITY = 'entity';
const LINK_TYPE_AUTHOR = 'author';
const LINK_TYPE_WIKILINK = 'wikilink';

export class TagGraphView extends ItemView {
    plugin: any;
    graphData: any = { nodes: [], links: [] };

    private graphInstance: any;
    private highlightNodes = new Set();
    private highlightLinks = new Set();
    private hoverNode: any = null;
    private showOrphanTags: boolean = true;
    private showTags: boolean = true;
    private showOnlyPrimaryTags: boolean = false;
    private graphLayerRef: HTMLElement | null = null;

    constructor(leaf: WorkspaceLeaf, plugin: any) {
        super(leaf);
        this.plugin = plugin;
    }

    getViewType() { return VIEW_TYPE_TAG_GRAPH; }
    getDisplayText() { return 'TagFlow Analytics'; }

    async onOpen() {
        const container = this.contentEl;
        container.empty();
        container.addClass('tagflow-graph-container');
        container.style.position = 'relative';
        container.style.height = '100%';
        container.style.overflow = 'hidden';

        // 1. Graph Layer
        const graphLayer = container.createDiv({ cls: 'tagflow-graph-layer' });
        graphLayer.style.position = 'absolute';
        graphLayer.style.top = '0';
        graphLayer.style.left = '0';
        graphLayer.style.width = '100%';
        graphLayer.style.height = '100%';
        graphLayer.style.zIndex = '0';
        this.graphLayerRef = graphLayer;

        // 2. Prepare data
        this.refreshData();

        // 3. Init graph (NO d3Force('link', null) — keep default forces!)
        this.initGraph(graphLayer);

        // 4. Responsive resize
        new ResizeObserver(() => {
            if (this.graphInstance) {
                this.graphInstance.width(graphLayer.clientWidth).height(graphLayer.clientHeight);
            }
        }).observe(graphLayer);

        // 5. Hover-link preview on mousemove
        let lastHovered: any = null;
        graphLayer.addEventListener('mousemove', (event: MouseEvent) => {
            if (this.hoverNode && this.hoverNode.type === 'file' && this.hoverNode !== lastHovered) {
                lastHovered = this.hoverNode;
                const linktext = this.hoverNode.id.replace(/\.md$/, '');
                this.app.workspace.trigger('hover-link', {
                    event: event,
                    source: VIEW_TYPE_TAG_GRAPH,
                    hoverParent: this,
                    targetEl: graphLayer,
                    linktext: linktext,
                    sourcePath: '',
                    state: { scroll: 0 }
                });
            } else if (!this.hoverNode) {
                lastHovered = null;
            }
        });

        // 6. Settings Overlay
        this.createSettingsOverlay(container);

        // 7. Apply settings
        this.applySettings();
    }

    initGraph(graphLayer: HTMLElement) {
        // @ts-ignore
        this.graphInstance = ForceGraph()
            (graphLayer)
            .graphData(this.graphData)
            .nodeId('id')
            .nodeLabel((node: any) => {
                if (node.type === 'file' && node.meta) {
                    const m = node.meta;
                    let tip = `${node.name}`;
                    if (m.beitragstyp) tip += `\nTyp: ${m.beitragstyp}`;
                    if (m.relevanz) tip += `\nRelevanz: ${m.relevanz}/10`;
                    if (m.positionierung) tip += `\nPositionierung: ${m.positionierung}`;
                    if (m.forschungsgebiete?.length) tip += `\nGebiete: ${m.forschungsgebiete.join(', ')}`;
                    return tip;
                }
                return node.name;
            })
            .nodeAutoColorBy('group')
            .nodeVal('val')
            .onNodeClick((node: any) => {
                this.app.workspace.openLinkText(node.id, '', true);
            })
            .onNodeHover((node: any) => {
                if ((!node && !this.highlightNodes.size) || (node && this.hoverNode === node)) return;

                this.highlightNodes.clear();
                this.highlightLinks.clear();

                if (node) {
                    this.highlightNodes.add(node);
                    this.graphData.links.forEach((link: any) => {
                        if (link.source.id === node.id || link.target.id === node.id) {
                            this.highlightLinks.add(link);
                            this.highlightNodes.add(link.source);
                            this.highlightNodes.add(link.target);
                        }
                    });
                }

                this.hoverNode = node || null;
            })
            .linkColor((link: any) => this.highlightLinks.has(link) ? '#ff9900' : '#555555')
            .linkWidth((link: any) => this.highlightLinks.has(link) ? 2 : 1)
            .nodeCanvasObjectMode(() => 'replace')
            .autoPauseRedraw(false)
            .nodeCanvasObject((node: any, ctx: CanvasRenderingContext2D, globalScale: number) => {
                const label = node.name;
                const fontSize = 10 / globalScale;

                // Degree-based sizing for tags, fixed for files/authors
                let baseRadius: number;
                if (node.type === 'tag') {
                    baseRadius = Math.sqrt(node.degree || 1) * 1.5 / globalScale;
                } else {
                    baseRadius = 5 / globalScale;
                }

                // Apply node val scaling
                baseRadius *= Math.sqrt(Math.max(node.val || 1, 0.3));

                // Dimming for non-highlighted nodes
                const isDimmed = this.hoverNode && !this.highlightNodes.has(node);
                const isHighlighted = this.highlightNodes.has(node);
                ctx.globalAlpha = isDimmed ? 0.15 : (node.isSecondary ? 0.45 : 1);

                // Glow effect for highlighted nodes
                if (isHighlighted && this.hoverNode) {
                    ctx.shadowColor = '#fff';
                    ctx.shadowBlur = 20 / globalScale;
                }

                const drawRadius = isHighlighted ? baseRadius * 1.5 : baseRadius;

                // Determine color
                let fillColor = node.color || '#888';
                if (node.type === 'file') {
                    fillColor = '#ffffff';
                } else if (node.type === 'author') {
                    fillColor = '#ff4444';
                }
                ctx.fillStyle = fillColor;

                // Draw shape based on contribution type
                const contribType = node.meta?.beitragstyp || node.meta?.contribution_type || '';
                const shape = (node.type === 'file' && contribType)
                    ? (CONTRIB_SHAPES[contribType] || 'circle')
                    : 'circle';

                switch (shape) {
                    case 'diamond':
                        drawDiamond(ctx, node.x, node.y, drawRadius);
                        break;
                    case 'square':
                        drawSquare(ctx, node.x, node.y, drawRadius);
                        break;
                    case 'triangle':
                        drawTriangle(ctx, node.x, node.y, drawRadius);
                        break;
                    case 'hexagon':
                        drawHexagon(ctx, node.x, node.y, drawRadius);
                        break;
                    default:
                        ctx.beginPath();
                        ctx.arc(node.x, node.y, drawRadius, 0, 2 * Math.PI, false);
                        ctx.fill();
                        break;
                }

                // Reset shadow
                ctx.shadowColor = 'transparent';
                ctx.shadowBlur = 0;

                // Golden border ring for primary tags
                if (node.type === 'tag' && node.isPrimary) {
                    ctx.strokeStyle = '#FFD700';
                    ctx.lineWidth = 1.2 / globalScale;
                    ctx.beginPath();
                    ctx.arc(node.x, node.y, drawRadius + 1 / globalScale, 0, 2 * Math.PI, false);
                    ctx.stroke();
                }

                // Draw text (only when zoomed in or highlighted)
                if (globalScale > 3 || isHighlighted) {
                    ctx.font = `${fontSize}px Sans-Serif`;
                    ctx.textAlign = 'center';
                    ctx.textBaseline = 'middle';
                    ctx.fillStyle = isHighlighted ? '#fff' : (node.isSecondary ? '#777' : '#aaa');
                    ctx.fillText(label, node.x, node.y + drawRadius + fontSize * 0.8);
                }

                ctx.globalAlpha = 1;
            })
            .width(graphLayer.clientWidth || 800)
            .height(graphLayer.clientHeight || 600)
            .cooldownTicks(100);

        // Configure differential link forces via the existing d3 link force
        this.configureLinkForces();
    }

    configureLinkForces() {
        if (!this.graphInstance) return;

        // Get the existing link force (created by force-graph by default)
        const linkForce = this.graphInstance.d3Force('link');
        if (linkForce) {
            linkForce
                .distance((link: any) => {
                    switch (link.linkType) {
                        case LINK_TYPE_DOMAIN: return 30;
                        case LINK_TYPE_PRIMARY: return 60;
                        case LINK_TYPE_ENTITY: return 120;
                        case LINK_TYPE_AUTHOR: return 80;
                        case LINK_TYPE_WIKILINK: return 80;
                        default: return 50;
                    }
                })
                .strength((link: any) => {
                    switch (link.linkType) {
                        case LINK_TYPE_DOMAIN: return 1.0;
                        case LINK_TYPE_PRIMARY: return 0.7;
                        case LINK_TYPE_ENTITY: return 0.2;
                        case LINK_TYPE_AUTHOR: return 0.5;
                        case LINK_TYPE_WIKILINK: return 0.5;
                        default: return 0.3;
                    }
                });
        }

        this.graphInstance.d3ReheatSimulation();
    }

    // ═══════════════════════════════════════════════════════════════
    // SETTINGS OVERLAY
    // ═══════════════════════════════════════════════════════════════

    createSettingsOverlay(container: HTMLElement) {
        const overlay = container.createDiv({ cls: 'tagflow-settings-overlay' });

        Object.assign(overlay.style, {
            position: 'absolute',
            top: '10px',
            right: '10px',
            background: 'rgba(30, 30, 30, 0.95)',
            border: '1px solid #555',
            padding: '12px',
            borderRadius: '8px',
            zIndex: '99999',
            width: '280px',
            maxHeight: '85vh',
            overflowY: 'auto',
            pointerEvents: 'auto',
            display: 'block',
            color: '#ccc',
            fontSize: '13px',
            fontFamily: 'var(--font-interface)'
        });
        (overlay.style as any).backdropFilter = 'blur(12px)';

        // Header
        const header = overlay.createDiv();
        header.style.display = 'flex';
        header.style.justifyContent = 'space-between';
        header.style.alignItems = 'center';
        header.style.marginBottom = '10px';
        header.createEl('h3', { text: 'TagFlow Controls' }).style.margin = '0';

        const refreshBtn = header.createEl('button', { text: '↻' });
        refreshBtn.title = 'Graph aktualisieren';
        refreshBtn.style.cursor = 'pointer';
        refreshBtn.onclick = () => {
            this.refreshData();
            this.updateGraph();
            this.graphInstance?.d3ReheatSimulation();
        };

        // ── FILTER ──
        this.createSection(overlay, 'Filter', (content: HTMLElement) => {
            // Search
            const searchDiv = content.createDiv();
            searchDiv.style.marginBottom = '8px';
            const searchInput = searchDiv.createEl('input', { type: 'text', placeholder: 'Datei suchen...' });
            Object.assign(searchInput.style, {
                width: '100%', padding: '6px', borderRadius: '4px',
                border: '1px solid #555', background: '#2a2a2a', color: '#ccc'
            });

            // Tags toggle
            this.createToggle(content, 'Tags', this.showTags, (val: boolean) => {
                this.showTags = val;
                this.refreshData();
                this.updateGraph();
                this.graphInstance?.d3ReheatSimulation();
            });

            // Primary Tags only toggle
            this.createToggle(content, 'Nur Primary Tags', this.showOnlyPrimaryTags, (val: boolean) => {
                this.showOnlyPrimaryTags = val;
                this.refreshData();
                this.updateGraph();
                this.graphInstance?.d3ReheatSimulation();
            });

            // Folder Filter
            const folderDiv = content.createDiv();
            folderDiv.style.marginTop = '8px';
            folderDiv.createEl('label', { text: 'Ordner' }).style.fontSize = '11px';
            const folderInput = folderDiv.createEl('input', { type: 'text', placeholder: 'z.B. Promotion/Paper Collection' });
            folderInput.value = this.plugin.settings.folderFilter || '';
            Object.assign(folderInput.style, {
                width: '100%', padding: '4px', marginTop: '4px',
                background: '#2a2a2a', border: '1px solid #555',
                borderRadius: '4px', color: '#ccc', fontSize: '12px'
            });
            folderInput.onchange = async () => {
                this.plugin.settings.folderFilter = folderInput.value.trim();
                await this.plugin.saveSettings();
                this.refreshData();
                this.rebuildCategoryCheckboxes(catContainer);
                this.updateGraph();
                this.graphInstance?.d3ReheatSimulation();
            };

            // Orphan Tags
            this.createToggle(content, 'Verwaiste Tags', this.showOrphanTags, (val: boolean) => {
                this.showOrphanTags = val;
                this.refreshData();
                this.updateGraph();
                this.graphInstance?.d3ReheatSimulation();
            });

            // Authors
            this.createToggle(content, 'Autoren', this.plugin.settings.showAuthors, async (val: boolean) => {
                this.plugin.settings.showAuthors = val;
                await this.plugin.saveSettings();
                this.refreshData();
                this.updateGraph();
                this.graphInstance?.d3ReheatSimulation();
            });

            // Dynamic Category Checkboxes
            const catLabel = content.createDiv();
            catLabel.style.marginTop = '8px';
            catLabel.createEl('label', { text: 'Kategorien' }).style.fontSize = '11px';
            const catContainer = content.createDiv();
            catContainer.style.marginTop = '4px';
            this.rebuildCategoryCheckboxes(catContainer);
        });

        // ── DARSTELLUNG ──
        this.createSection(overlay, 'Darstellung', (content: HTMLElement) => {
            this.createSliderSetting(content, 'Knotengröße', 0.5, 5, 0.1, this.plugin.settings.nodeSize || 1, async (val: number) => {
                this.plugin.settings.nodeSize = val;
                await this.plugin.saveSettings();
                this.refreshData();
                this.updateGraph();
            });

            this.createSliderSetting(content, 'Linkstärke', 0.5, 5, 0.1, 1, (val: number) => {
                this.graphInstance?.linkWidth(val);
            });

            this.createSliderSetting(content, 'Text ab Zoom', 0, 2, 0.1, 1, (_val: number) => {
                // Reserved for text fade threshold
            });

            this.createToggle(content, 'Pfeile', false, (val: boolean) => {
                this.graphInstance?.linkDirectionalArrowLength(val ? 6 : 0);
            });
        });

        // ── KRÄFTE ──
        this.createSection(overlay, 'Kräfte', (content: HTMLElement) => {
            this.createSliderSetting(content, 'Zentrum', 0, 1, 0.05, 0.3, (val: number) => {
                const center = this.graphInstance?.d3Force('center');
                if (center && center.strength) center.strength(val);
                this.graphInstance?.d3ReheatSimulation();
            });

            this.createSliderSetting(content, 'Abstoßung', -500, 0, 10, -100, (val: number) => {
                this.graphInstance?.d3Force('charge')?.strength(val);
                this.graphInstance?.d3ReheatSimulation();
            });

            this.createSliderSetting(content, 'Link-Stärke', 0, 2, 0.1, 1, (val: number) => {
                this.graphInstance?.d3Force('link')?.strength(val);
                this.graphInstance?.d3ReheatSimulation();
            });

            this.createSliderSetting(content, 'Link-Distanz', 10, 200, 5, 50, (val: number) => {
                this.graphInstance?.d3Force('link')?.distance(val);
                this.graphInstance?.d3ReheatSimulation();
            });
        });

        // ── LEGENDE ──
        this.createSection(overlay, 'Legende (Formen)', (content: HTMLElement) => {
            const shapes: string[][] = [
                ['●', 'Empirisch'],
                ['◇', 'Survey'],
                ['□', 'Benchmark'],
                ['△', 'Theoretisch'],
                ['⬡', 'Tool / Framework']
            ];
            shapes.forEach(([icon, label]: string[]) => {
                const row = content.createDiv();
                row.style.display = 'flex';
                row.style.alignItems = 'center';
                row.style.marginBottom = '3px';
                row.style.fontSize = '12px';
                const iconSpan = row.createEl('span', { text: icon });
                iconSpan.style.marginRight = '8px';
                iconSpan.style.fontSize = '16px';
                row.createEl('span', { text: label });
            });
        });
    }

    // ═══════════════════════════════════════════════════════════════
    // UI HELPERS
    // ═══════════════════════════════════════════════════════════════

    createSection(parent: HTMLElement, title: string, populate: (content: HTMLElement) => void) {
        const details = parent.createEl('details');
        details.open = true;
        details.style.marginBottom = '10px';

        const summary = details.createEl('summary', { text: title });
        summary.style.cursor = 'pointer';
        summary.style.fontWeight = 'bold';
        summary.style.marginBottom = '8px';
        summary.style.color = '#fff';

        const content = details.createDiv();
        content.style.paddingLeft = '8px';
        populate(content);
    }

    createToggle(parent: HTMLElement, label: string, defaultVal: boolean, onChange: (val: boolean) => void) {
        const div = parent.createDiv();
        div.style.display = 'flex';
        div.style.justifyContent = 'space-between';
        div.style.alignItems = 'center';
        div.style.marginBottom = '6px';
        div.createEl('span', { text: label });
        const toggle = div.createEl('input', { type: 'checkbox' });
        toggle.checked = defaultVal;
        toggle.style.cursor = 'pointer';
        toggle.onchange = () => onChange(toggle.checked);
    }

    createSliderSetting(parent: HTMLElement, label: string, min: number, max: number, step: number, defaultVal: number, onChange: (val: number) => void) {
        const div = parent.createDiv();
        div.style.marginBottom = '10px';
        const labelDiv = div.createDiv();
        labelDiv.style.display = 'flex';
        labelDiv.style.justifyContent = 'space-between';
        labelDiv.style.marginBottom = '4px';
        labelDiv.style.fontSize = '12px';
        labelDiv.createEl('span', { text: label });
        const valueSpan = labelDiv.createEl('span', { text: String(defaultVal) });
        valueSpan.style.color = '#888';
        const slider = div.createEl('input', { type: 'range' });
        slider.min = String(min);
        slider.max = String(max);
        slider.step = String(step);
        slider.value = String(defaultVal);
        slider.style.width = '100%';
        slider.style.cursor = 'pointer';
        slider.oninput = () => {
            const val = parseFloat(slider.value);
            valueSpan.textContent = val.toFixed(2);
            onChange(val);
        };
    }

    rebuildCategoryCheckboxes(container: HTMLElement) {
        container.empty();
        const groups = new Set<string>();
        (this.graphData.nodes || []).forEach((n: any) => {
            if (n.group && n.group !== 'Uncategorized' && n.group !== 'Author') {
                groups.add(n.group);
            }
        });

        const hiddenCategories: string[] = this.plugin.settings.hiddenCategories || [];
        const sortedGroups = Array.from(groups).sort();

        sortedGroups.forEach((group: string) => {
            const isVisible = !hiddenCategories.includes(group);
            this.createToggle(container, group, isVisible, async (val: boolean) => {
                if (val) {
                    this.plugin.settings.hiddenCategories =
                        this.plugin.settings.hiddenCategories.filter((c: string) => c !== group);
                } else {
                    if (!this.plugin.settings.hiddenCategories.includes(group)) {
                        this.plugin.settings.hiddenCategories.push(group);
                    }
                }
                await this.plugin.saveSettings();
                this.refreshData();
                this.updateGraph();
                this.graphInstance?.d3ReheatSimulation();
            });
        });

        if (sortedGroups.length === 0) {
            container.createEl('span', { text: 'Keine Kategorien gefunden' }).style.fontSize = '11px';
        }
    }

    // ═══════════════════════════════════════════════════════════════
    // DATA
    // ═══════════════════════════════════════════════════════════════

    refreshData() {
        const allFiles = this.app.vault.getMarkdownFiles();
        const folderFilter: string = this.plugin.settings.folderFilter || '';
        const allowedPrefixes: string[] = this.plugin.settings.allowedTagPrefixes || ['DOM/', 'CON/', 'MET/', 'HW/', 'ARC/', 'FRA/', 'TOL/'];

        // Filter files by folder
        const files = folderFilter
            ? allFiles.filter((f: any) => f.path.includes(folderFilter))
            : allFiles;

        const nodes: any[] = [];
        const links: any[] = [];
        const fileIdMap = new Set<string>();

        const hiddenCategories: string[] = this.plugin.settings.hiddenCategories || [];
        const hiddenContribTypes: string[] = this.plugin.settings.hiddenContribTypes || [];
        const showAuthors: boolean = this.plugin.settings.showAuthors;
        const sizeByRelevance: boolean = this.plugin.settings.sizeByRelevance;
        const minRelevance: number = this.plugin.settings.minRelevance || 1;
        const colorBy: string = this.plugin.settings.colorBy || 'domain';
        const nodeSize: number = this.plugin.settings.nodeSize || 1;

        // ── Pre-collect ALL primary_tags globally ──
        const globalPrimaryTags = new Set<string>();
        files.forEach((file: any) => {
            const cache = this.app.metadataCache.getFileCache(file);
            const fm = cache?.frontmatter;
            const pt: string[] = fm?.['primary_tags'] || [];
            pt.forEach((t: string) => {
                globalPrimaryTags.add(t.toLowerCase().replace(/\s+/g, '_').replace(/[^a-z0-9_\/\-]/g, ''));
            });
        });

        files.forEach((file: any) => {
            const cache = this.app.metadataCache.getFileCache(file);
            const frontmatter = cache?.frontmatter;

            // Min Relevance Filter
            const relevance: number = frontmatter?.relevanz || frontmatter?.relevance || 0;
            if (frontmatter?.type === 'paper' && relevance > 0 && relevance < minRelevance) return;

            // Contribution Type Filter
            const contribType: string = frontmatter?.beitragstyp || frontmatter?.contribution_type || '';
            if (contribType && hiddenContribTypes.includes(contribType)) return;

            // Collect all tags
            const allFileTags = new Set<string>();

            // Inline tags
            (cache?.tags || []).forEach((t: any) => {
                allFileTags.add(t.tag.replace('#', ''));
            });

            // Frontmatter tags
            if (frontmatter?.['tags']) {
                const fmTags = Array.isArray(frontmatter['tags'])
                    ? frontmatter['tags']
                    : [frontmatter['tags']];
                fmTags.forEach((t: string) => allFileTags.add(t));
            }

            // Determine group based on colorBy
            let group = 'Uncategorized';
            if (allFileTags.size > 0) {
                const firstTag = Array.from(allFileTags)[0];
                const parts = firstTag.split('/');
                if (parts.length > 0) group = parts[0];
            }

            if (colorBy === 'domain') {
                const domains = frontmatter?.forschungsgebiete || frontmatter?.research_domains || [];
                if (domains.length > 0) {
                    group = domains[0];
                } else {
                    const domTag = Array.from(allFileTags).find((t: string) => t.startsWith('DOM/'));
                    if (domTag) {
                        group = domTag.replace('DOM/', '').replace(/_/g, ' ');
                    }
                }
            } else if (colorBy === 'type') {
                group = contribType || 'unknown';
            }

            // Apply folder filter path check
            if (folderFilter && !file.path.startsWith(folderFilter)) return;

            if (hiddenCategories.includes(group)) return;

            // Node size
            let nodeVal = 1 * nodeSize;
            if (sizeByRelevance && relevance > 0) {
                nodeVal = (relevance / 5) * nodeSize;
            }

            // Authors
            let authors: string[] = [];
            if (frontmatter?.['authors'] && Array.isArray(frontmatter['authors'])) {
                authors = frontmatter['authors'];
            } else if (frontmatter?.['author']) {
                authors = Array.isArray(frontmatter['author']) ? frontmatter['author'] : [frontmatter['author']];
            }

            nodes.push({
                id: file.path,
                name: file.basename,
                group: group,
                val: nodeVal,
                authors: authors,
                type: 'file',
                isSecondary: false,
                meta: {
                    beitragstyp: contribType,
                    contribution_type: contribType,
                    relevanz: relevance,
                    positionierung: frontmatter?.positionierung || frontmatter?.positioning || '',
                    forschungsgebiete: frontmatter?.forschungsgebiete || frontmatter?.research_domains || []
                }
            });
            fileIdMap.add(file.path);

            // Author Nodes
            if (showAuthors) {
                authors.forEach((author: string) => {
                    const authorId = `author_${author}`;
                    if (!nodes.find((n: any) => n.id === authorId)) {
                        nodes.push({
                            id: authorId,
                            name: author,
                            group: 'Author',
                            val: 1.5 * nodeSize,
                            type: 'author',
                            isSecondary: false
                        });
                        fileIdMap.add(authorId);
                    }
                    links.push({ source: file.path, target: authorId, linkType: LINK_TYPE_AUTHOR });
                });
            }

            // Tag Nodes
            if (this.showTags) {
                allFileTags.forEach((tagName: string) => {
                    const tagPrefix = tagName.split('/')[0];
                    if (hiddenCategories.some((c: string) => tagPrefix === c || tagName.startsWith(c + '/'))) return;

                    const parts = tagName.split('/');
                    const baseName = parts.length > 1 ? parts.slice(1).join('/') : tagName;
                    const normalizedBase = baseName.toLowerCase().replace(/\s+/g, '_').replace(/[^a-z0-9_\/\-]/g, '');
                    const isPrimary = globalPrimaryTags.has(normalizedBase) || globalPrimaryTags.has(tagName.toLowerCase());
                    const isWorkflowTag = allowedPrefixes.some((p: string) => tagName.startsWith(p));

                    // Skip secondary tags if "Nur Primary Tags" is active
                    if (this.showOnlyPrimaryTags && !isPrimary) return;

                    const tagId = `tag_${tagName}`;
                    if (!nodes.find((n: any) => n.id === tagId)) {
                        const tagGroup = parts.length > 0 ? parts[0] : 'Tag';

                        nodes.push({
                            id: tagId,
                            name: tagName,
                            group: tagGroup,
                            val: (isWorkflowTag ? 1.0 : 0.5) * nodeSize,
                            type: 'tag',
                            isPrimary: isPrimary,
                            isSecondary: !isPrimary && !isWorkflowTag
                        });
                        fileIdMap.add(tagId);
                    }

                    // Differential link type: DOM > Primary > Entity
                    const isDomainTag = tagName.startsWith('DOM/');
                    let linkType = LINK_TYPE_WIKILINK;
                    if (isDomainTag) linkType = LINK_TYPE_DOMAIN;
                    else if (isPrimary) linkType = LINK_TYPE_PRIMARY;
                    else if (isWorkflowTag) linkType = LINK_TYPE_ENTITY;

                    links.push({
                        source: file.path,
                        target: tagId,
                        linkType: linkType
                    });
                });
            }
        });

        console.log(`[TagFlow] Refresh complete: ${nodes.length} nodes, ${links.length} links`);

        // Wikilinks
        files.forEach((file: any) => {
            if (!fileIdMap.has(file.path)) return;
            const cache = this.app.metadataCache.getFileCache(file);
            if (!cache || !cache.links) return;
            cache.links.forEach((link: any) => {
                const targetPath = this.app.metadataCache.getFirstLinkpathDest(link.link, file.path)?.path;
                if (targetPath && fileIdMap.has(targetPath)) {
                    links.push({
                        source: file.path,
                        target: targetPath,
                        linkType: LINK_TYPE_WIKILINK
                    });
                }
            });
        });

        // Calculate degree for all nodes
        const degreeMap = new Map<string, number>();
        links.forEach((link: any) => {
            const src: string = typeof link.source === 'object' ? link.source.id : link.source;
            const tgt: string = typeof link.target === 'object' ? link.target.id : link.target;
            degreeMap.set(src, (degreeMap.get(src) || 0) + 1);
            degreeMap.set(tgt, (degreeMap.get(tgt) || 0) + 1);
        });
        nodes.forEach((n: any) => {
            n.degree = degreeMap.get(n.id) || 0;
        });

        // Orphan tag filtering
        let finalNodes = nodes;
        let finalLinks = links;

        if (!this.showOrphanTags) {
            const orphanIds = new Set<string>(
                nodes.filter((n: any) => n.type === 'tag' && (n.degree || 0) <= 1).map((n: any) => n.id)
            );
            finalNodes = nodes.filter((n: any) => !orphanIds.has(n.id));
            finalLinks = links.filter((l: any) => {
                const src: string = typeof l.source === 'object' ? l.source.id : l.source;
                const tgt: string = typeof l.target === 'object' ? l.target.id : l.target;
                return !orphanIds.has(src) && !orphanIds.has(tgt);
            });
        }

        this.graphData = { nodes: finalNodes, links: finalLinks };
    }

    applySettings() {
        if (!this.graphInstance) return;
        this.graphInstance.nodeVal((node: any) => node.val);
    }

    updateGraph() {
        if (this.graphInstance) {
            this.graphInstance.graphData(this.graphData);
            this.configureLinkForces();
            this.applySettings();
        }
    }
}
