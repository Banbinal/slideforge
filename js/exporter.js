/**
 * SlideForge - PPTX Exporter
 * Generates PPTX by cloning template slides and injecting content
 */

const Exporter = {
    /**
     * Export presentation as PPTX
     * @param {ArrayBuffer} pptxBlob - Original PPTX template
     * @param {Object} template - Template with slide definitions
     * @param {Object} presentation - Generated presentation
     */
    async export(pptxBlob, template, presentation) {
        if (!pptxBlob) {
            throw new Error('No template loaded');
        }

        if (!presentation?.slides?.length) {
            throw new Error('No slides to export');
        }

        // Load the original PPTX
        const zip = await JSZip.loadAsync(pptxBlob);

        // Build slide type lookup
        const slideTypeMap = {};
        (template.slides || []).forEach(s => { slideTypeMap[s.id] = s; });

        // Get list of original slide files
        const originalSlides = Object.keys(zip.files)
            .filter(name => /^ppt\/slides\/slide\d+\.xml$/.test(name))
            .sort((a, b) => {
                const numA = parseInt(a.match(/slide(\d+)/)[1], 10);
                const numB = parseInt(b.match(/slide(\d+)/)[1], 10);
                return numA - numB;
            });

        // Track new slides
        const newSlides = [];
        let nextSlideId = 256; // PPTX slide IDs start high

        // Process each slide in the presentation - read BEFORE deleting
        for (let i = 0; i < presentation.slides.length; i++) {
            const slide = presentation.slides[i];
            const slideType = slideTypeMap[slide.slideTypeId];

            if (!slideType) {
                console.warn(`Unknown slide type: ${slide.slideTypeId}`);
                continue;
            }

            // Get the source slide XML
            const sourceSlideIndex = slideType.slideIndex;
            const sourceSlideFile = `ppt/slides/slide${sourceSlideIndex + 1}.xml`;
            const sourceSlide = zip.file(sourceSlideFile);

            if (!sourceSlide) {
                console.warn(`Source slide not found: ${sourceSlideFile}`);
                continue;
            }

            let slideXml = await sourceSlide.async('string');

            // Also read the rels file NOW before we delete anything
            const sourceRelsPath = `ppt/slides/_rels/slide${sourceSlideIndex + 1}.xml.rels`;
            const sourceRels = zip.file(sourceRelsPath);
            let relsXml = null;
            if (sourceRels) {
                relsXml = await sourceRels.async('string');
            }

            // Inject content into the slide
            slideXml = this._injectContent(slideXml, slide, slideType);

            // Add to new slides
            const newSlideNum = i + 1;
            const newSlidePath = `ppt/slides/slide${newSlideNum}.xml`;

            newSlides.push({
                num: newSlideNum,
                path: newSlidePath,
                xml: slideXml,
                relsXml: relsXml,
                sourceIndex: sourceSlideIndex,
                slideId: nextSlideId++
            });
        }

        // Remove all original slides and their rels
        for (const slidePath of originalSlides) {
            zip.remove(slidePath);
            const relsPath = slidePath.replace('slides/', 'slides/_rels/').replace('.xml', '.xml.rels');
            if (zip.file(relsPath)) {
                zip.remove(relsPath);
            }
        }

        // Add new slides and their rels (using pre-read content)
        for (const newSlide of newSlides) {
            zip.file(newSlide.path, newSlide.xml);

            if (newSlide.relsXml) {
                const newRelsPath = `ppt/slides/_rels/slide${newSlide.num}.xml.rels`;
                zip.file(newRelsPath, newSlide.relsXml);
            }
        }

        // Find max rId to avoid conflicts with existing relationships
        const startRId = await this._findMaxRId(zip);

        // Update presentation.xml (assigns rIds to slides)
        await this._updatePresentationXml(zip, newSlides, startRId);

        // Update [Content_Types].xml
        await this._updateContentTypes(zip, newSlides);

        // Update presentation.xml.rels
        await this._updatePresentationRels(zip, newSlides);

        // Generate and download
        const blob = await zip.generateAsync({ type: 'blob' });
        const fileName = this._slugify(presentation.title || 'presentation') + '.pptx';
        this._download(blob, fileName);
    },

    /**
     * Inject content into slide XML
     */
    _injectContent(slideXml, slide, slideType) {
        const parser = new DOMParser();
        const doc = parser.parseFromString(slideXml, 'application/xml');

        // Build block lookup for individual editable blocks
        const blockMap = {};
        (slideType.blocks || []).forEach(b => {
            if (b.inferredStatus === 'editable' && !b.compositeId && b.type !== 'composite') {
                blockMap[b.id] = b;
            }
        });

        // Build composite lookup (composites are blocks with type='composite')
        const compositeMap = {};
        (slideType.blocks || []).filter(b => b.type === 'composite' && b.inferredStatus === 'editable').forEach(comp => {
            const children = (slideType.blocks || []).filter(b => b.compositeId === comp.id);
            compositeMap[comp.id] = {
                ...comp,
                children: children.map(c => ({
                    shapeId: c.shapeId,
                    label: c.compositeLabel || c.shapeId
                }))
            };
        });

        for (const block of slide.blocks || []) {
            // Check if it's a composite
            const composite = compositeMap[block.blockId];
            if (composite && composite.children) {
                // Handle composite blocks
                for (const child of composite.children) {
                    const label = child.label || child.shapeId;
                    const content = block.content?.[label];
                    if (content !== undefined) {
                        const textContent = String(content);
                        // Find the template block for this child to get formatting info
                        const childBlock = (slideType.blocks || []).find(b => b.shapeId === child.shapeId);
                        const parsedParagraphs = SlideRenderer.parseFormattedText(textContent, childBlock);
                        this._setShapeTextWithRuns(doc, child.shapeId, parsedParagraphs);
                    }
                }
            } else {
                // Handle regular blocks
                const templateBlock = blockMap[block.blockId];
                if (!templateBlock) continue;

                const content = block.content;
                if (content !== undefined) {
                    const textContent = this._contentToText(content, templateBlock.type);
                    const parsedParagraphs = SlideRenderer.parseFormattedText(textContent, templateBlock);
                    this._setShapeTextWithRuns(doc, templateBlock.shapeId, parsedParagraphs);
                }
            }
        }

        const serializer = new XMLSerializer();
        return serializer.serializeToString(doc);
    },

    /**
     * Convert content to text string based on type
     * Delegates to SlideRenderer.contentToText (without stripping markdown)
     */
    _contentToText(content, blockType) {
        if (typeof SlideRenderer !== 'undefined') {
            return SlideRenderer.contentToText(content, false); // Don't strip markdown
        }
        // Fallback
        if (typeof content === 'string') return content;
        if (Array.isArray(content)) return content.join('\n');
        return JSON.stringify(content);
    },

    /**
     * Set text content of a shape with formatted runs
     * @param {Document} doc - XML document
     * @param {string} shapeId - Shape ID path
     * @param {Array} paragraphs - Array of paragraph objects with runs
     */
    _setShapeTextWithRuns(doc, shapeId, paragraphs) {
        const spTree = doc.querySelector('spTree');
        if (!spTree) return;

        const shape = this._findShapeByPath(spTree, shapeId);
        if (!shape) {
            console.warn(`Shape not found: ${shapeId}`);
            return;
        }

        const txBody = shape.querySelector('txBody');
        if (!txBody) return;

        // Find paragraphs by local name (namespace-agnostic)
        const existingParas = Array.from(txBody.children).filter(el => el.localName === 'p');
        if (existingParas.length === 0) return;

        const aNs = 'http://schemas.openxmlformats.org/drawingml/2006/main';

        for (let i = 0; i < Math.max(existingParas.length, paragraphs.length); i++) {
            let para = existingParas[i];

            if (i >= existingParas.length) {
                // Clone last paragraph for new content
                const lastPara = existingParas[existingParas.length - 1];
                para = lastPara.cloneNode(true);
                txBody.appendChild(para);
            }

            if (i >= paragraphs.length) {
                // Remove extra paragraphs
                para.parentNode?.removeChild(para);
                continue;
            }

            const newPara = paragraphs[i];
            const runs = newPara.runs || [];

            // Get existing runs as templates (by local name)
            const existingRuns = Array.from(para.children).filter(el => el.localName === 'r');
            const templateRun = existingRuns[0];

            if (!templateRun) continue;

            // Clear existing runs (keep paragraph properties like pPr)
            existingRuns.forEach(r => r.parentNode?.removeChild(r));

            // Add new runs
            for (const run of runs) {
                // Handle break runs (soft line breaks within paragraph)
                if (run.isBreak) {
                    const br = doc.createElementNS(aNs, 'a:br');
                    para.appendChild(br);
                    continue;
                }

                const newRun = templateRun.cloneNode(true);

                // Update text content
                const textEl = Array.from(newRun.children).find(el => el.localName === 't');
                if (textEl) {
                    textEl.textContent = run.text || '';
                }

                // Find or create run properties
                let rPr = Array.from(newRun.children).find(el => el.localName === 'rPr');
                if (!rPr) {
                    rPr = doc.createElementNS(aNs, 'a:rPr');
                    newRun.insertBefore(rPr, newRun.firstChild);
                }

                // Apply formatting
                if (run.bold) {
                    rPr.setAttribute('b', '1');
                } else {
                    rPr.removeAttribute('b');
                }

                if (run.italic) {
                    rPr.setAttribute('i', '1');
                } else {
                    rPr.removeAttribute('i');
                }

                if (run.underline) {
                    rPr.setAttribute('u', 'sng');
                } else {
                    rPr.removeAttribute('u');
                }

                // Strikethrough
                if (run.strikethrough) {
                    rPr.setAttribute('strike', 'sngStrike');
                } else {
                    rPr.removeAttribute('strike');
                }

                // Caps (all or small)
                if (run.caps === 'all') {
                    rPr.setAttribute('cap', 'all');
                } else if (run.caps === 'small') {
                    rPr.setAttribute('cap', 'small');
                } else {
                    rPr.removeAttribute('cap');
                }

                // Baseline (superscript/subscript)
                if (run.baseline) {
                    rPr.setAttribute('baseline', String(run.baseline));
                } else {
                    rPr.removeAttribute('baseline');
                }

                if (run.fontSize) {
                    // Font size in OOXML is in hundredths of a point
                    rPr.setAttribute('sz', String(Math.round(run.fontSize * 100)));
                }

                // Apply color
                if (run.textColor?.scheme) {
                    // Remove existing color elements
                    const existingSolidFill = Array.from(rPr.children).find(el => el.localName === 'solidFill');
                    if (existingSolidFill) {
                        existingSolidFill.parentNode?.removeChild(existingSolidFill);
                    }

                    // Create scheme color
                    const solidFill = doc.createElementNS(aNs, 'a:solidFill');
                    const schemeClr = doc.createElementNS(aNs, 'a:schemeClr');
                    schemeClr.setAttribute('val', run.textColor.scheme);
                    solidFill.appendChild(schemeClr);
                    rPr.appendChild(solidFill);
                }

                para.appendChild(newRun);
            }
        }
    },

    /**
     * Set text content of a shape by shapeId (simple version, kept for fallback)
     */
    _setShapeText(doc, shapeId, newText) {
        const spTree = doc.querySelector('spTree');
        if (!spTree) return;

        // Parse shapeId path
        const shape = this._findShapeByPath(spTree, shapeId);
        if (!shape) {
            console.warn(`Shape not found: ${shapeId}`);
            return;
        }

        // Find text body
        const txBody = shape.querySelector('txBody');
        if (!txBody) return;

        // Split content into lines for multi-paragraph support
        const lines = newText.split('\n');
        const paragraphs = txBody.querySelectorAll('p');

        if (paragraphs.length === 0) return;

        // If we have fewer paragraphs than lines, we need to duplicate paragraphs
        // If we have more paragraphs than lines, we'll clear extras

        for (let i = 0; i < Math.max(paragraphs.length, lines.length); i++) {
            let para = paragraphs[i];

            if (i >= paragraphs.length) {
                // Need to create new paragraph by cloning the last one
                const lastPara = paragraphs[paragraphs.length - 1];
                para = lastPara.cloneNode(true);
                txBody.appendChild(para);
            }

            if (i >= lines.length) {
                // Remove extra paragraph
                para.parentNode?.removeChild(para);
                continue;
            }

            // Find all text elements and update
            const textElements = para.querySelectorAll('t');
            if (textElements.length > 0) {
                // Put all text in the first <t> element
                textElements[0].textContent = lines[i];
                // Clear other <t> elements
                for (let j = 1; j < textElements.length; j++) {
                    textElements[j].textContent = '';
                }
            }
        }
    },

    /**
     * Find a shape by its path-based shapeId
     */
    _findShapeByPath(spTree, shapeId) {
        const parts = String(shapeId).split('/');
        let current = spTree;

        for (let i = 0; i < parts.length; i++) {
            const part = parts[i];

            if (part.startsWith('grp')) {
                // Navigate into a group
                const grpIndex = parseInt(part.replace('grp', ''), 10);
                let grpCount = 0;

                for (const child of current.children) {
                    if (child.localName === 'grpSp') {
                        if (grpCount === grpIndex) {
                            current = child;
                            break;
                        }
                        grpCount++;
                    }
                }
            } else {
                // Final shape index
                const index = parseInt(part, 10);
                let shapeCount = 0;

                for (const child of current.children) {
                    if (['sp', 'pic', 'graphicFrame'].includes(child.localName)) {
                        if (shapeCount === index) {
                            return child;
                        }
                        shapeCount++;
                    }
                }
            }
        }

        return null;
    },

    /**
     * Update presentation.xml with new slide list
     */
    async _updatePresentationXml(zip, newSlides, startRId) {
        const presFile = zip.file('ppt/presentation.xml');
        if (!presFile) return;

        let presXml = await presFile.async('string');
        const parser = new DOMParser();
        const doc = parser.parseFromString(presXml, 'application/xml');

        // Find sldIdLst
        const sldIdLst = doc.querySelector('sldIdLst');
        if (sldIdLst) {
            // Clear existing slides
            while (sldIdLst.firstChild) {
                sldIdLst.removeChild(sldIdLst.firstChild);
            }

            // Add new slides with unique rIds
            const ns = 'http://schemas.openxmlformats.org/presentationml/2006/main';
            const rNs = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

            for (let i = 0; i < newSlides.length; i++) {
                const slide = newSlides[i];
                const sldId = doc.createElementNS(ns, 'p:sldId');
                sldId.setAttribute('id', String(slide.slideId));
                slide.rId = `rId${startRId + i}`;  // Store for rels update
                sldId.setAttributeNS(rNs, 'r:id', slide.rId);
                sldIdLst.appendChild(sldId);
            }
        }

        const serializer = new XMLSerializer();
        zip.file('ppt/presentation.xml', serializer.serializeToString(doc));
    },

    /**
     * Update [Content_Types].xml
     */
    async _updateContentTypes(zip, newSlides) {
        const ctFile = zip.file('[Content_Types].xml');
        if (!ctFile) return;

        let ctXml = await ctFile.async('string');
        const parser = new DOMParser();
        const doc = parser.parseFromString(ctXml, 'application/xml');

        const types = doc.documentElement;
        const ns = types.namespaceURI;

        // Remove old slide overrides
        const overrides = Array.from(types.querySelectorAll('Override'));
        for (const override of overrides) {
            if (override.getAttribute('PartName')?.match(/\/ppt\/slides\/slide\d+\.xml$/)) {
                override.parentNode?.removeChild(override);
            }
        }

        // Add new slide overrides
        for (const slide of newSlides) {
            const override = doc.createElementNS(ns, 'Override');
            override.setAttribute('PartName', `/${slide.path}`);
            override.setAttribute('ContentType', 'application/vnd.openxmlformats-officedocument.presentationml.slide+xml');
            types.appendChild(override);
        }

        const serializer = new XMLSerializer();
        zip.file('[Content_Types].xml', serializer.serializeToString(doc));
    },

    /**
     * Update presentation.xml.rels
     */
    async _updatePresentationRels(zip, newSlides) {
        const relsFile = zip.file('ppt/_rels/presentation.xml.rels');
        if (!relsFile) return;

        let relsXml = await relsFile.async('string');
        const parser = new DOMParser();
        const doc = parser.parseFromString(relsXml, 'application/xml');

        const relationships = doc.documentElement;
        const ns = relationships.namespaceURI;

        // Remove old slide relationships
        const rels = Array.from(relationships.querySelectorAll('Relationship'));
        for (const rel of rels) {
            if (rel.getAttribute('Target')?.match(/slides\/slide\d+\.xml$/)) {
                rel.parentNode?.removeChild(rel);
            }
        }

        // Add new slide relationships using the rId assigned in _updatePresentationXml
        for (const slide of newSlides) {
            const rel = doc.createElementNS(ns, 'Relationship');
            rel.setAttribute('Id', slide.rId);
            rel.setAttribute('Type', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide');
            rel.setAttribute('Target', `slides/slide${slide.num}.xml`);
            relationships.appendChild(rel);
        }

        const serializer = new XMLSerializer();
        zip.file('ppt/_rels/presentation.xml.rels', serializer.serializeToString(doc));
    },

    /**
     * Find the highest rId in presentation.xml.rels
     */
    async _findMaxRId(zip) {
        const relsFile = zip.file('ppt/_rels/presentation.xml.rels');
        if (!relsFile) return 100;

        const relsXml = await relsFile.async('string');
        const parser = new DOMParser();
        const doc = parser.parseFromString(relsXml, 'application/xml');

        let maxId = 0;
        const rels = doc.querySelectorAll('Relationship');
        rels.forEach(rel => {
            const id = rel.getAttribute('Id');
            if (id && id.startsWith('rId')) {
                const num = parseInt(id.replace('rId', ''), 10);
                if (!isNaN(num) && num > maxId) {
                    maxId = num;
                }
            }
        });

        return maxId + 1;
    },

    /**
     * Convert string to URL-safe slug
     */
    _slugify(text) {
        return text
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '')
            .substring(0, 50);
    },

    /**
     * Trigger file download
     */
    _download(blob, fileName) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }
};

// Make available globally
window.Exporter = Exporter;
