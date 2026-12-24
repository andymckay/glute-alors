function initSite() {
    // Load tooltips
    const tooltipTriggerList = document.querySelectorAll(
        '[data-bs-toggle="tooltip"]'
    );
    const tooltipList = [...tooltipTriggerList].map(
        (tooltipTriggerEl) => new bootstrap.Tooltip(tooltipTriggerEl)
    );

    // Do a timezone check
    const browserTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const userTimezone = document.getElementById("timezone");
    if (userTimezone) {
        if (userTimezone.innerText !== browserTimezone) {
            const timezoneElement = document.getElementById("timezone-alert");
            if (timezoneElement) {
                timezoneElement.classList.remove("d-none");
            }
        }
    }

    // On the profile page, say which timezone the browser is in next to the
    // one the profile has picked.
    const browserTimezoneField = document.querySelector("[data-browser-timezone]");
    if (browserTimezoneField) {
        browserTimezoneField.textContent = `Your browser's timezone: ${browserTimezone}`;
    }

    // Hook up switch theme
    function switchTheme(event) {
        let html = document.getElementsByTagName("html")[0];
        let theme = html.getAttribute("data-bs-theme") === "dark" ? "light" : "dark";
        html.setAttribute("data-bs-theme", theme);
        localStorage.setItem("theme", theme);
        event.preventDefault();
    }

    for (let el of document.getElementsByClassName("theme-switch")) {
        el.addEventListener("click", switchTheme);
    }

    const popoverTriggerList = document.querySelectorAll('[data-bs-toggle="popover"]')
    const popoverList = [...popoverTriggerList].map(popoverTriggerEl => new bootstrap.Popover(popoverTriggerEl))
};

function initHeartRateCharts() {
    const NS = "http://www.w3.org/2000/svg";
    const W = 600;
    const H = 100;
    const PAD_L = 8;
    const PAD_R = 8;
    const Y_TOP = 16;
    const Y_BOTTOM = 84;
    const PLOT_W = W - PAD_L - PAD_R;

    // Collect every chart with its data series and overlay elements.
    const charts = [...document.querySelectorAll("svg.hr-chart")]
        .map((svg) => {
            let series = [];
            try {
                series = JSON.parse(svg.getAttribute("data-series") || "[]");
            } catch (error) {
                return null;
            }
            if (!Array.isArray(series) || series.length < 2) {
                return null;
            }

            // Optional cumulative-distance dataset used for the tooltips.
            let distanceSeries = [];
            const distanceAttr = svg.getAttribute("data-distance");
            if (distanceAttr) {
                try {
                    distanceSeries = JSON.parse(distanceAttr);
                } catch (error) {
                    distanceSeries = [];
                }
            }

            const wrap = svg.parentElement;
            wrap.style.position = "relative";

            // Vertical crosshair line, added to the SVG itself.
            const line = document.createElementNS(NS, "line");
            line.setAttribute("stroke", "#6c757d");
            line.setAttribute("stroke-width", "1");
            line.setAttribute("stroke-dasharray", "3 3");
            line.setAttribute("y1", String(Y_TOP));
            line.setAttribute("y2", String(Y_BOTTOM));
            line.style.visibility = "hidden";
            svg.appendChild(line);

            // Tooltip bubble, positioned over the chart.
            const tip = document.createElement("div");
            tip.setAttribute("aria-hidden", "true");
            tip.style.position = "absolute";
            tip.style.pointerEvents = "none";
            tip.style.background = "#212529";
            tip.style.color = "#fff";
            tip.style.padding = "2px 8px";
            tip.style.borderRadius = "4px";
            tip.style.fontSize = "12px";
            tip.style.display = "none";
            tip.style.zIndex = "10";
            tip.style.whiteSpace = "nowrap";
            wrap.appendChild(tip);

            return {
                svg,
                series,
                distanceSeries,
                line,
                tip,
                metric: svg.getAttribute("data-metric") || "hr",
            };
        })
        .filter(Boolean);

    if (charts.length === 0) {
        return;
    }

    const formatTime = (seconds) => {
        seconds = Math.max(0, Math.round(seconds));
        const hours = Math.floor(seconds / 3600);
        const minutes = Math.floor((seconds % 3600) / 60);
        const secs = seconds % 60;
        const mm = String(minutes).padStart(2, "0");
        const ss = String(secs).padStart(2, "0");
        return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
    };

    const formatValue = (metric, value) => {
        if (metric === "pace") {
            const paceSeconds = Math.max(0, Math.round(value));
            const minutes = Math.floor(paceSeconds / 60);
            const secs = paceSeconds % 60;
            return `${minutes}:${String(secs).padStart(2, "0")} /km`;
        }
        if (metric === "elevation") {
            return `${Math.round(value)} m`;
        }
        if (metric === "power") {
            return `${Math.round(value)} W`;
        }
        return `${Math.round(value)} bpm`;
    };

    // x position (viewBox units) of a series index within a given chart.
    const xAt = (chart, index) =>
        PAD_L + (PLOT_W * index) / (chart.series.length - 1);

    // Index of the sample closest to the given time (seconds).
    const nearestIndex = (series, target) => {
        let low = 0;
        let high = series.length - 1;
        while (high - low > 1) {
            const mid = (low + high) >> 1;
            if (series[mid][0] <= target) {
                low = mid;
            } else {
                high = mid;
            }
        }
        const lowGap = Math.abs(series[low][0] - target);
        const highGap = Math.abs(series[high][0] - target);
        return lowGap <= highGap ? low : high;
    };

    // Move every chart's crosshair + tooltip to the same moment in time.
    const syncToTime = (targetTime) => {
        charts.forEach((chart) => {
            const index = nearestIndex(chart.series, targetTime);
            const point = chart.series[index];
            const viewBoxX = xAt(chart, index);

            chart.line.setAttribute("x1", String(viewBoxX));
            chart.line.setAttribute("x2", String(viewBoxX));
            chart.line.style.visibility = "visible";

            let distanceText = "";
            if (chart.distanceSeries.length >= 2) {
                const distIndex = nearestIndex(
                    chart.distanceSeries,
                    targetTime
                );
                const km = chart.distanceSeries[distIndex][1];
                distanceText = ` · ${km.toFixed(1)} km`;
            }
            chart.tip.textContent =
                `${formatValue(chart.metric, point[1])} · ${formatTime(targetTime)}${distanceText}`;
            chart.tip.style.display = "block";

            const rect = chart.svg.getBoundingClientRect();
            const pixelX = (viewBoxX / W) * rect.width;
            const tipWidth = chart.tip.offsetWidth;
            const maxLeft = rect.width - tipWidth - 4;
            chart.tip.style.left = `${Math.max(4, Math.min(pixelX + 10, maxLeft))}px`;
            chart.tip.style.top = `${(rect.height / H) * Y_TOP}px`;
        });

        if (window.workoutRoute) {
            window.workoutRoute.show(targetTime);
        }
    };

    const hideAll = () => {
        charts.forEach((chart) => {
            chart.line.style.visibility = "hidden";
            chart.tip.style.display = "none";
        });
        if (window.workoutRoute) {
            window.workoutRoute.hide();
        }
    };

    charts.forEach((chart) => {
        chart.svg.addEventListener("pointermove", (event) => {
            const rect = chart.svg.getBoundingClientRect();
            if (!rect.width || !rect.height) {
                return;
            }
            let viewBoxX = ((event.clientX - rect.left) / rect.width) * W;
            viewBoxX = Math.max(PAD_L, Math.min(W - PAD_R, viewBoxX));

            const index = Math.round(
                ((viewBoxX - PAD_L) / PLOT_W) * (chart.series.length - 1)
            );
            const clamped = Math.max(0, Math.min(chart.series.length - 1, index));
            syncToTime(chart.series[clamped][0]);
        });

        chart.svg.addEventListener("pointerleave", hideAll);
    });
}

function initTheme() {
    let theme = localStorage.getItem("theme");
    if (!theme) {
        theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    if (theme) {
        document.getElementsByTagName("html")[0].setAttribute("data-bs-theme", theme);
    }
}

function sundayKey(value) {
    // The week key of a YYYY-MM-DD string, as the Sunday of its Monday-based week.
    const date = new Date(value + "T12:00:00");
    date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${date.getFullYear()}-${month}-${day}`;
}

function movePlannedWorkout(card, cell) {
    const from = card.closest(".js-planned-drop");
    const token = document.querySelector("[name=csrfmiddlewaretoken]");
    if (!from || from === cell || !token) {
        return;
    }

    fetch(card.dataset.moveUrl, {
        method: "POST",
        headers: {
            "X-CSRFToken": token.value,
            "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({ date: cell.dataset.date }),
    })
        .then((response) => {
            if (!response.ok) {
                throw new Error(`Could not move the workout (${response.status}).`);
            }
            if (sundayKey(from.dataset.date) === sundayKey(cell.dataset.date)) {
                // Same week: move the card, the weekly summary is unchanged.
                cell.appendChild(card);
            } else {
                // A move between weeks changes the weekly summaries, so re-render.
                window.location.reload();
            }
        })
        .catch((error) => {
            window.alert(error.message);
            window.location.reload();
        });
}

function initCalendarDragAndDrop() {
    const cards = document.querySelectorAll(".js-planned-card");
    const cells = document.querySelectorAll(".js-planned-drop");
    if (!cards.length || !cells.length) {
        return;
    }

    let dragged = null;

    cards.forEach((card) => {
        // Only the drag button starts a drag, so the links inside the card
        // stay clickable.
        card.querySelectorAll("a").forEach((link) => {
            link.draggable = false;
        });
        const handle = card.querySelector(".js-drag-handle");
        if (!handle) {
            return;
        }
        handle.draggable = true;
        handle.addEventListener("dragstart", (event) => {
            dragged = card;
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData("text/plain", card.dataset.plannedId);
            card.classList.add("dragging");
        });
        handle.addEventListener("dragend", () => {
            dragged = null;
            card.classList.remove("dragging");
        });
    });

    cells.forEach((cell) => {
        cell.addEventListener("dragover", (event) => {
            event.preventDefault();
            event.dataTransfer.dropEffect = "move";
            cell.classList.add("drag-over");
        });
        cell.addEventListener("dragleave", () => cell.classList.remove("drag-over"));
        cell.addEventListener("drop", (event) => {
            event.preventDefault();
            cell.classList.remove("drag-over");
            if (dragged) {
                movePlannedWorkout(dragged, cell);
            }
        });
    });
}

function initAddPlannedModal() {
    // The "Add plan" links all open one shared modal; carry the day they were
    // clicked on into the form and title.
    const modal = document.getElementById("add-planned");
    if (!modal) {
        return;
    }
    modal.addEventListener("show.bs.modal", (event) => {
        const trigger = event.relatedTarget;
        const date = trigger && trigger.dataset ? trigger.dataset.date : "";
        const dateInput = modal.querySelector('[name="workout_date"]');
        if (dateInput && date) {
            dateInput.value = date;
        }
        const title = modal.querySelector(".modal-title");
        if (title) {
            title.textContent = date
                ? `Plan a workout for ${date}`
                : "Plan a workout";
        }
    });
}

function pickRandom() {
    const msgs = [
        "Performing stretches...",
        "Lacing shoes...",
        "Fiddling with watch...",
        "Give me a second...",
        "Grabbing electrolytes...",
    ]
    return msgs[Math.floor(Math.random() * msgs.length)];
}

function initBusyForms() {
    // Deleting, editing and duplicating a planned workout all post and then
    // load the next page. Keep a spinner up while that happens.
    const modalElement = document.getElementById("thinking");
    if (!modalElement) {
        return;
    }
    document.addEventListener("submit", (event) => {
        const form = event.target;
        if (!(form instanceof HTMLFormElement) || !form.matches(".js-busy-form")) {
            return;
        }
        if (form.dataset.confirm && !window.confirm(form.dataset.confirm)) {
            event.preventDefault();
            return;
        }
        document.getElementById("thinking-message").innerText = pickRandom();
        bootstrap.Modal.getOrCreateInstance(modalElement).show();
    });
}

function initSavedWorkoutPicker() {
    // A saved-workout picker fills in the notes of the form it belongs to.
    // Delegated so it covers every modal on the calendar and the add page.
    document.addEventListener("change", (event) => {
        const picker = event.target;
        if (!(picker instanceof HTMLSelectElement) || picker.name !== "saved_workout") {
            return;
        }
        const form = picker.form;
        const notes = form ? form.querySelector('textarea[name="notes"]') : null;
        const option = picker.selectedOptions[0];
        const text = option ? option.dataset.text : "";
        if (notes && text) {
            notes.value = text;
        }
    });
}

function initCalendarStickyHeader() {
    const header = document.querySelector(".day-header");
    if (!header) {
        return;
    }
    const HIDE_DELAY = 400;
    let timer;
    window.addEventListener(
        "scroll",
        () => {
            header.classList.add("scrolling");
            clearTimeout(timer);
            timer = window.setTimeout(() => {
                header.classList.remove("scrolling");
            }, HIDE_DELAY);
        },
        { passive: true }
    );
}

function initExerciseFormset() {
    const container = document.getElementById("exercise-rows");
    const addButton = document.getElementById("add-exercise-row");
    const template = document.getElementById("empty-exercise-row");
    const totalForms = document.querySelector('input[name="exercises-TOTAL_FORMS"]');
    const headerTemplate = document.getElementById("empty-superset-header");
    if (!container || !addButton || !template || !totalForms) {
        return;
    }

    // Exercises the server considers timed: those ask for a time, not reps.
    const timedIdsElement = document.getElementById("timed-exercise-ids");
    const timedIds = new Set(
        timedIdsElement ? JSON.parse(timedIdsElement.textContent).map(Number) : []
    );
    // Supersets are labelled with these, in the order they appear.
    const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

    // Where the description and picture of a chosen exercise come from.
    const detailUrlElement = document.getElementById("exercise-detail-url");
    const detailUrlTemplate = detailUrlElement ? JSON.parse(detailUrlElement.textContent) : null;

    const rows = () => Array.from(container.querySelectorAll(".exercise-row"));
    // Removed rows are left in place, hidden, so the formset still sees them.
    const liveRows = () => rows().filter((row) => !row.classList.contains("d-none"));
    const letterOf = (row) => row.querySelector('input[name$="-superset"]');

    const toggleFields = (root, selector, hidden) => {
        root.querySelectorAll(selector).forEach((field) => {
            field.classList.toggle("d-none", hidden);
        });
    };

    // Drill into a row's set template, which querySelectorAll skips.
    const setTemplateOf = (row) => row.querySelector(".set-template");

    // The values a set repeats from one set to the next.
    const SET_FIELDS = ["reps", "duration", "weight", "rest"];

    // A row's sets, leaving out any that have been removed.
    const liveSetRows = (row) =>
        Array.from(row.querySelectorAll(".set-row")).filter(
            (setRow) => !setRow.classList.contains("d-none")
        );

    /** Give every field of a new set the value the previous set has. */
    const repeatPreviousSet = (setRow, previous) => {
        if (!previous) {
            return;
        }
        SET_FIELDS.forEach((field) => {
            const source = previous.querySelector(`input[name$="-${field}"]`);
            const target = setRow.querySelector(`input[name$="-${field}"]`);
            if (source && target) {
                target.value = source.value;
            }
        });
    };

    /** Fill in the exercise's description and picture. */
    const fillDetail = (block, details) => {
        const description = block.querySelector('[data-detail-panel="description"]');
        const text = description.querySelector(".exercise-instructions");
        const imagePanel = block.querySelector('[data-detail-panel="image"]');
        const image = imagePanel.querySelector("img");

        const hasText = Boolean(details.description);
        text.textContent = details.description || "";
        text.classList.toggle("d-none", !hasText);
        description
            .querySelector("[data-detail-missing]")
            .classList.toggle("d-none", hasText);

        const hasImage = Boolean(details.image);
        if (hasImage) {
            image.src = details.image;
            image.alt = details.name || "";
        } else {
            image.removeAttribute("src");
        }
        image.classList.toggle("d-none", !hasImage);
        imagePanel.querySelector("[data-detail-missing]").classList.toggle("d-none", hasImage);
    };

    const clearDetail = (row) => {
        const block = row.querySelector("[data-exercise-detail]");
        if (!block) {
            return;
        }
        delete block.dataset.exerciseId;
        block.querySelectorAll("[data-detail-panel]").forEach((panel) => {
            panel.classList.add("d-none");
        });
        block.querySelectorAll(".js-toggle-detail").forEach((button) => {
            button.setAttribute("aria-expanded", "false");
        });
        block.querySelectorAll(".exercise-instructions").forEach((text) => {
            text.textContent = "";
        });
        const image = block.querySelector("img");
        if (image) {
            image.removeAttribute("src");
        }
    };

    /** Fetch an exercise's details, once per exercise chosen in a row. */
    const loadDetail = (row) => {
        const block = row.querySelector("[data-exercise-detail]");
        const select = row.querySelector('select[name$="-exercise_id"]');
        const exerciseId = select.value;
        if (!block || !exerciseId || !detailUrlTemplate) {
            return Promise.resolve();
        }
        if (block.dataset.exerciseId === exerciseId) {
            return Promise.resolve();
        }
        const url = detailUrlTemplate.replace("__id__", exerciseId);
        return fetch(url)
            .then((response) => (response.ok ? response.json() : null))
            .then((details) => {
                if (!details) {
                    throw new Error("no details");
                }
                fillDetail(block, details);
                block.dataset.exerciseId = exerciseId;
            })
            .catch(() => {
                fillDetail(block, {
                    name: "",
                    description: "Could not load the details for this exercise.",
                    image: null,
                });
            });
    };

    /** Show a set as done when its checkbox is ticked. */
    const syncSetRow = (setRow) => {
        const done = setRow.querySelector('input[name$="-completed"]');
        setRow.classList.toggle("completed", Boolean(done && done.checked));
    };

    /** Bring one row's fields in line with its exercise and its superset. */
    const syncRow = (row) => {
        const select = row.querySelector('select[name$="-exercise_id"]');
        const timed = Boolean(select) && timedIds.has(Number(select.value));
        row.dataset.timed = String(timed);
        row.querySelectorAll(".set-row").forEach((setRow) =>
            toggleFields(setRow, ".reps-fields", timed)
        );
        row.querySelectorAll(".set-row").forEach((setRow) =>
            toggleFields(setRow, ".timed-fields", !timed)
        );

        // A superset rests at the end of each round, so its exercises do not
        // rest after their own sets.
        const letter = letterOf(row).value;
        row.dataset.superset = letter;
        row.classList.toggle("superset-member", Boolean(letter));
        toggleFields(row, ".rest-fields", Boolean(letter));

        const setTemplate = setTemplateOf(row);
        if (setTemplate) {
            toggleFields(setTemplate.content, ".reps-fields", timed);
            toggleFields(setTemplate.content, ".timed-fields", !timed);
            toggleFields(setTemplate.content, ".rest-fields", Boolean(letter));
        }

        const detail = row.querySelector("[data-exercise-detail]");
        if (detail) {
            detail.classList.toggle("d-none", !select || !select.value);
        }
    };

    // Row i owns the "exercises-<i>-…" fields and the "sets<i>-…" ones, so
    // moving a row means rewriting both.
    const renumber = (root, index) =>
        root.querySelectorAll("input, select, label").forEach((element) => {
            ["name", "id", "for"].forEach((attribute) => {
                const value = element.getAttribute(attribute);
                if (!value) {
                    return;
                }
                element.setAttribute(
                    attribute,
                    value
                        .replace(/(^|_)exercises-\d+-/g, `$1exercises-${index}-`)
                        .replace(/(^|_)sets\d+-/g, `$1sets${index}-`)
                );
            });
        });

    /** Renumber every prefix so the formset order matches the order on screen. */
    const renumberAll = () =>
        rows().forEach((row, index) => {
            renumber(row, index);
            const setTemplate = setTemplateOf(row);
            if (setTemplate) {
                renumber(setTemplate.content, index);
            }
        });

    const makeHeader = () =>
        headerTemplate
            ? document
                  .createRange()
                  .createContextualFragment(headerTemplate.innerHTML)
                  .firstElementChild
            : null;

    const renameHeader = (header, letter) => {
        header.dataset.superset = letter;
        header.querySelector(".js-superset-letter").textContent = letter;
        header.querySelectorAll("input").forEach((input) => {
            input.name = `superset-${letter}-${input.name.split("-").pop()}`;
        });
    };

    /**
     * Label the runs of grouped rows A, B, C… and put a header on each one.
     *
     * The header moves with its group, so a rest already entered stays with
     * the exercises it was entered for.
     */
    const syncGroups = () => {
        const headers = new Map(
            Array.from(container.querySelectorAll(".superset-header")).map(
                (header) => [header.dataset.superset, header]
            )
        );
        let labels = 0;
        let seen = "";
        let run = [];

        const close = () => {
            if (!run.length) {
                return;
            }
            // One exercise on its own is not a superset, and only so many
            // letters are available to label them with.
            const letter =
                run.length > 1 && labels < LETTERS.length ? LETTERS[labels++] : "";
            const header = headers.get(seen);
            headers.delete(seen);
            run.forEach((row) => {
                letterOf(row).value = letter;
                row.dataset.superset = letter;
                row.classList.toggle("superset-member", Boolean(letter));
            });
            if (letter && headerTemplate) {
                const element = header || makeHeader();
                renameHeader(element, letter);
                run[0].parentElement.insertBefore(element, run[0]);
            } else if (header) {
                header.remove();
            }
            run = [];
        };

        liveRows().forEach((row) => {
            const letter = letterOf(row).value;
            if (letter && letter === seen) {
                run.push(row);
                return;
            }
            close();
            seen = letter;
            if (letter) {
                run.push(row);
            }
        });
        close();
        headers.forEach((header) => header.remove());
    };

    /** Everything that has to follow a row being added, moved or regrouped. */
    const sync = () => {
        renumberAll();
        syncGroups();
        rows().forEach(syncRow);
        container.querySelectorAll(".set-row").forEach(syncSetRow);
    };

    const freeLetter = () => {
        const used = new Set(liveRows().map((row) => letterOf(row).value));
        return LETTERS.split("").find((letter) => !used.has(letter)) || LETTERS[0];
    };

    /** Drop ``row`` onto ``target``, so the two are done as a superset. */
    const groupWith = (row, target) => {
        const letter = letterOf(target).value;
        if (letter && letter === letterOf(row).value) {
            return;
        }
        // Land at the end of the target's group, to keep a group a run of rows.
        let last = target;
        liveRows().forEach((other) => {
            if (other === target || (letter && letterOf(other).value === letter)) {
                last = other;
            }
        });
        last.after(row);
        const grouped = letter || freeLetter();
        letterOf(target).value = grouped;
        letterOf(row).value = grouped;
        sync();
    };

    /**
     * The row and place a drop at this point would affect.
     *
     * Dropping near the top or bottom edge reorders the exercises; dropping on
     * the middle of a row groups the two exercises into a superset.
     */
    const dropTargetAt = (x, y, dragged) => {
        const element = document.elementFromPoint(x, y);
        if (!element || !element.closest) {
            return null;
        }
        const row = element.closest(".exercise-row");
        if (!row || row === dragged || row.classList.contains("d-none")) {
            return null;
        }
        const bounds = row.getBoundingClientRect();
        const offset = bounds.height ? (y - bounds.top) / bounds.height : 0.5;
        if (offset < 0.2) {
            return { row, position: "before" };
        }
        if (offset > 0.8) {
            return { row, position: "after" };
        }
        return { row, position: "group" };
    };

    /** The first or last row of a group, so the whole group keeps together. */
    const groupEdge = (row, position) => {
        const letter = letterOf(row).value;
        if (!letter) {
            return row;
        }
        let edge = row;
        let sibling =
            position === "before" ? row.previousElementSibling : row.nextElementSibling;
        while (
            sibling &&
            sibling.classList.contains("exercise-row") &&
            letterOf(sibling).value === letter
        ) {
            edge = sibling;
            sibling =
                position === "before"
                    ? sibling.previousElementSibling
                    : sibling.nextElementSibling;
        }
        return edge;
    };

    /** Move an exercise before or after another, outside any superset it has. */
    const moveRow = (row, target, position) => {
        const targetLetter = letterOf(target).value;
        const edge =
            targetLetter && targetLetter !== letterOf(row).value
                ? groupEdge(target, position)
                : target;
        if (position === "before") {
            edge.before(row);
        } else {
            edge.after(row);
        }
        sync();
    };

    const startDrag = (event, row) => {
        if (event.pointerType === "mouse" && event.button !== 0) {
            return;
        }
        event.preventDefault();
        row.classList.add("dragging");
        document.body.classList.add("dragging-superset");

        let target = null;
        const clearTarget = () => {
            if (!target) {
                return;
            }
            target.row.classList.remove("drop-target", "drop-before", "drop-after");
            target = null;
        };
        const highlight = (found) => {
            if (
                found === target ||
                (found &&
                    target &&
                    found.row === target.row &&
                    found.position === target.position)
            ) {
                return;
            }
            clearTarget();
            target = found;
            if (target) {
                target.row.classList.add(
                    target.position === "group"
                        ? "drop-target"
                        : `drop-${target.position}`
                );
            }
        };

        // Follow the pointer anywhere on the page, not just over the handle.
        const onMove = (moveEvent) =>
            highlight(dropTargetAt(moveEvent.clientX, moveEvent.clientY, row));

        const onEnd = (endEvent) => {
            document.removeEventListener("pointermove", onMove);
            document.removeEventListener("pointerup", onEnd);
            document.removeEventListener("pointercancel", onEnd);
            row.classList.remove("dragging");
            document.body.classList.remove("dragging-superset");
            if (endEvent.type === "pointercancel") {
                clearTarget();
                return;
            }
            highlight(dropTargetAt(endEvent.clientX, endEvent.clientY, row));
            const found = target;
            clearTarget();
            if (!found) {
                return;
            }
            if (found.position === "group") {
                groupWith(row, found.row);
            } else {
                moveRow(row, found.row, found.position);
            }
        };

        document.addEventListener("pointermove", onMove);
        document.addEventListener("pointerup", onEnd);
        document.addEventListener("pointercancel", onEnd);
    };

    sync();

    // Switching exercise swaps the reps field for a time (or back).
    container.addEventListener("change", (event) => {
        const select = event.target.closest('select[name$="-exercise_id"]');
        if (select) {
            const row = select.closest(".exercise-row");
            clearDetail(row);
            syncRow(row);
            return;
        }
        const completed = event.target.closest('input[name$="-completed"]');
        if (completed) {
            syncSetRow(completed.closest(".set-row"));
        }
    });

    // Sets of an exercise tend to repeat each other, so a field that is set on
    // one set is carried into the sets that follow it.
    container.addEventListener("input", (event) => {
        const input = event.target.closest(".set-row input");
        const setRow = input && input.closest(".set-row");
        const field = input && SET_FIELDS.find((name) => input.name.endsWith(`-${name}`));
        if (!setRow || !field) {
            return;
        }
        const sets = liveSetRows(setRow.closest(".exercise-row"));
        const from = sets.indexOf(setRow);
        if (from < 0) {
            return;
        }
        sets.slice(from + 1).forEach((later) => {
            const sameField = later.querySelector(`input[name$="-${field}"]`);
            if (sameField) {
                sameField.value = input.value;
            }
        });
    });

    container.addEventListener("pointerdown", (event) => {
        const handle = event.target.closest(".js-superset-handle");
        if (handle) {
            startDrag(event, handle.closest(".exercise-row"));
        }
    });

    addButton.addEventListener("click", () => {
        const index = parseInt(totalForms.value, 10);
        // Django's placeholder names the new row's own fields; the sets inside
        // it keep theirs, for the "+ Add set" button to fill in later.
        const html = template.innerHTML
            .replace(/__exercise__/g, index)
            .replace(/exercises-__prefix__-/g, `exercises-${index}-`);
        const row = document.createRange().createContextualFragment(html).firstElementChild;
        container.appendChild(row);
        totalForms.value = index + 1;
        sync();
    });

    container.addEventListener("click", (event) => {
        const toggle = event.target.closest(".js-toggle-detail");
        if (toggle) {
            const row = toggle.closest(".exercise-row");
            const block = toggle.closest("[data-exercise-detail]");
            const panel = block.querySelector(
                `[data-detail-panel="${toggle.dataset.detail}"]`
            );
            const opening = panel.classList.contains("d-none");
            toggle.setAttribute("aria-expanded", String(opening));
            if (opening) {
                loadDetail(row).then(() => panel.classList.remove("d-none"));
            } else {
                panel.classList.add("d-none");
            }
            return;
        }
        const ungroup = event.target.closest(".js-ungroup");
        if (ungroup) {
            const header = ungroup.closest(".superset-header");
            liveRows().forEach((row) => {
                if (letterOf(row).value === header.dataset.superset) {
                    letterOf(row).value = "";
                }
            });
            sync();
            return;
        }
        const addSet = event.target.closest(".js-add-set");
        if (addSet) {
            const row = addSet.closest(".exercise-row");
            const setTotal = row.querySelector('input[name$="-TOTAL_FORMS"]');
            const setTemplate = setTemplateOf(row);
            const previous = liveSetRows(row).pop();
            const index = parseInt(setTotal.value, 10);
            // The set row on screen and the one the JS clones are the same
            // partial; the clone is named with Django's placeholder.
            const html = setTemplate.innerHTML.replace(/__prefix__/g, index);
            const setRow = document.createRange().createContextualFragment(html).firstElementChild;
            repeatPreviousSet(setRow, previous);
            setTemplate.parentElement.insertBefore(setRow, setTemplate);
            setTotal.value = index + 1;
            syncRow(row);
            syncSetRow(setRow);
            return;
        }
        const removeExercise = event.target.closest(".js-remove-exercise");
        if (removeExercise) {
            const row = removeExercise.closest(".exercise-row");
            const deleted = row.querySelector('input[name$="-DELETE"]');
            if (deleted) {
                deleted.checked = true;
            }
            row.classList.add("d-none");
            sync();
            return;
        }
        const removeSet = event.target.closest(".js-remove-set");
        if (removeSet) {
            const setRow = removeSet.closest(".set-row");
            const deleted = setRow.querySelector('input[name$="-DELETE"]');
            if (deleted) {
                deleted.checked = true;
            }
            setRow.classList.add("d-none");
        }
    });
}

/**
 * Doing a workout: one set at a time, with the rest counted down.
 *
 * Each step is a plain form that works on its own; this only takes over the
 * ticking, the moving between sets and the countdown.
 */
function initWorkoutRunner() {
    const runner = document.querySelector("[data-perform]");
    if (!runner) {
        return;
    }

    // The sets in the order they are done in, which is not the order the page
    // holds them in: a superset's sets sit under their own exercises, while it
    // is done a round at a time. The server numbers them as it goes.
    const steps = Array.from(runner.querySelectorAll(".perform-step")).sort(
        (one, other) => Number(one.dataset.step) - Number(other.dataset.step)
    );
    const restPanel = runner.querySelector("[data-rest-panel]");
    // The rest is a modal: it takes the screen until the countdown is done,
    // and only the buttons on it get you out of it.
    const restModal = restPanel
        ? new bootstrap.Modal(restPanel, {
              backdrop: "static",
              keyboard: false,
          })
        : null;
    const restTime = runner.querySelector("[data-rest-time]");
    const restNext = runner.querySelector("[data-rest-next]");
    // The timer a timed set counts down with, started by hand from its row.
    const timerPanel = runner.querySelector("[data-timer-panel]");
    const timerModal = timerPanel
        ? new bootstrap.Modal(timerPanel, {
              backdrop: "static",
              keyboard: false,
          })
        : null;
    const timerTime = runner.querySelector("[data-timer-time]");
    const timerSide = runner.querySelector("[data-timer-side]");
    const timerExercise = runner.querySelector("[data-timer-exercise]");
    const timerStart = runner.querySelector("[data-timer-start]");
    const timerPause = runner.querySelector("[data-timer-pause]");
    const doneCount = runner.querySelector("[data-done-count]");
    const elapsed = runner.querySelector("[data-elapsed]");
    const showAll = runner.querySelector("[data-show-all]");
    const pickedInput = runner.querySelector("[name='entry']");
    const logForm = runner.querySelector(".perform-log");
    const logButton = runner.querySelector(".perform-log-button");
    const doneSummary = runner.querySelector("[data-done-summary]");
    const exerciseGroups = Array.from(
        runner.querySelectorAll("[data-exercise-group]")
    );
    const finishForm = runner.querySelector("[data-finish-workout]");
    const finishLabel = finishForm && finishForm.querySelector("[data-finish-label]");
    const finishButton = finishForm && finishForm.querySelector("button");
    const total = steps.length;
    const csrf = runner.querySelector("[name=csrfmiddlewaretoken]");
    const stepsUrl = window.location.href;
    let finished = runner.dataset.finished === "true";
    let restTimer = null;
    // When the rest is up on the clock, so time spent in a background tab is
    // not counted as rest still to come.
    let restEndsAt = 0;
    let restHideTimer = null;
    // The set the timer belongs to, how long it has left, and what it started
    // from, so the same set can be counted down again.
    let timerStep = null;
    let timerLeft = 0;
    let timerPlanned = 0;
    let timerInterval = null;
    // When the running countdown's current second began on the clock, so the
    // seconds that have passed can be counted off even if ticks were held
    // back while the page was in the background.
    let timerTickAt = 0;
    // A unilateral set is timed on each side in turn: the labels say which
    // side the countdown is on, and the index says how far through them it is.
    const TIMER_SIDES = ["Left side", "Right side"];
    let timerSides = [];
    let timerSideIndex = 0;
    // Whether the countdown has been started, so a paused one offers to
    // continue rather than to start from the top.
    let timerStarted = false;
    // Pressing start gives the set this long to get you into position before
    // its own time begins.
    const TIMER_LEAD_IN = 3;
    let timerLead = 0;
    let audio = null;
    // How long the workout had been going when the page was drawn, turned into
    // a start time on the browser's own clock so the timer keeps up from here.
    // A finished workout's clock is left where it stopped.
    const startedAt = elapsed
        ? Date.now() - (Number(elapsed.dataset.elapsed) || 0) * 1000
        : null;
    let stoppedAt =
        elapsed && elapsed.dataset.finished === "true" ? Date.now() : null;

    const isDone = (step) => step.dataset.done === "true";

    const groupOf = (step) => (step ? step.closest("[data-exercise-group]") : null);

    /** The superset an exercise belongs to, if any. */
    const supersetOf = (step) => {
        const group = groupOf(step);
        return group ? group.dataset.superset || "" : "";
    };

    // Which exercise is being logged: the one picked from the full list, or the
    // one holding the first set still to do. `showEveryGroup` opens the lot,
    // which is where the page starts when it is linked to as #all or when that
    // is the view the user chose last.
    const SHOW_ALL_KEY = "weights.perform.show-all";
    const storedShowAll = () => {
        try {
            return window.localStorage.getItem(SHOW_ALL_KEY);
        } catch (error) {
            return null;
        }
    };
    // The view the user chose last wins over a link's #all, so coming back to
    // the page puts the workout up the way it was left.
    const rememberedShowAll = storedShowAll();
    // The exercise the page was asked to open on, left there when a set was
    // added to it or a link was made to it.
    const requestedEntry = new URLSearchParams(window.location.search).get("entry");
    const requestedGroup = exerciseGroups.find(
        (group) => group.dataset.exerciseGroup === requestedEntry
    );
    let pickedGroup =
        requestedGroup && requestedGroup.querySelector('[data-done="false"]')
            ? requestedGroup
            : null;
    // Comments live in the whole-workout view, so a link straight to them has
    // to bring that view up rather than landing on a hidden section.
    const wantsComments = window.location.hash === "#comments";
    let showEveryGroup =
        wantsComments ||
        (rememberedShowAll === null
            ? window.location.hash === "#all"
            : rememberedShowAll === "all");

    /** The link says what pressing it will do. */
    const paintShowAll = () => {
        if (showAll) {
            showAll.textContent = showEveryGroup
                ? "Show one exercise"
                : "Show all exercises";
        }
    };

    /**
     * Remember the view the user chose, and keep the address bar in step with
     * it, so a reload or a return to the page comes back to the same one.
     */
    const rememberShowAll = () => {
        try {
            window.localStorage.setItem(
                SHOW_ALL_KEY,
                showEveryGroup ? "all" : "one"
            );
        } catch (error) {
            // Private browsing can refuse storage; the page still works.
        }
        const base = `${window.location.pathname}${window.location.search}`;
        if (showEveryGroup) {
            if (window.location.hash !== "#all") {
                window.history.replaceState(null, "", `${base}#all`);
            }
        } else if (window.location.hash === "#all") {
            window.history.replaceState(null, "", base);
        }
    };

    /** Switch the page between the whole workout and one exercise at a time. */
    const setShowEveryGroup = (value) => {
        showEveryGroup = value;
        rememberShowAll();
        paintShowAll();
    };

    /**
     * The group to put in front of the user: the exercise they picked, which
     * stays put until the workout's own order has reason to move on, or the one
     * holding the first set still to do.
     */
    const groupToShow = () => {
        if (pickedGroup) {
            return pickedGroup;
        }
        const next = steps.find((step) => !isDone(step));
        return next ? groupOf(next) : groupOf(steps[steps.length - 1]);
    };

    /**
     * The first set still to do in a superset after the one just logged,
     * wrapping round to its first exercise for the next round. Null once the
     * superset has nothing left to do.
     */
    const nextInSuperset = (step) => {
        const superset = supersetOf(step);
        if (!superset) {
            return null;
        }
        const index = steps.indexOf(step);
        const ordered = steps.slice(index + 1).concat(steps.slice(0, index));
        return (
            ordered.find(
                (other) => !isDone(other) && supersetOf(other) === superset
            ) || null
        );
    };

    /**
     * Let the workout's own order back in once a set is logged: an exercise in
     * a superset hands the page to the next exercise in its rounds, which
     * brings the first one back round for the next round. An exercise on its
     * own keeps its place until its sets are done.
     */
    const releasePick = (logged) => {
        if (!pickedGroup || !logged || !supersetOf(logged)) {
            return;
        }
        const next = nextInSuperset(logged);
        pickedGroup = next ? groupOf(next) : null;
    };

    const formatTime = (seconds) => {
        const minutes = Math.floor(Math.max(0, seconds) / 60);
        const secs = Math.max(0, seconds) % 60;
        return `${minutes}:${String(secs).padStart(2, "0")}`;
    };

    /** How long the workout has been going, which stops when it is finished. */
    const paintElapsed = () => {
        if (!elapsed || startedAt === null) {
            return;
        }
        const until = stoppedAt === null ? Date.now() : stoppedAt;
        elapsed.textContent = formatTime(Math.floor((until - startedAt) / 1000));
    };

    /** The set being done: the next one of the exercise on show. */
    const currentIndex = () => {
        const shown = steps.filter((step) => groupOf(step) === groupToShow());
        const found = shown.findIndex((step) => !isDone(step));
        // Nothing left in it: the last set of the exercise is the one it ends
        // on.
        const step = shown[found === -1 ? shown.length - 1 : found];
        return step ? steps.indexOf(step) : 0;
    };

    const showCurrent = () => {
        const current = currentIndex();
        steps.forEach((step, index) => {
            step.classList.toggle("current", index === current);
        });
        // The exercise goes on show before the scroll, or the row it scrolls
        // to would still be hidden.
        updateProgress();
        if (steps[current]) {
            steps[current].scrollIntoView({ block: "center" });
        }
    };

    /**
     * Show one exercise at a time: the group holding the first set still to do,
     * so finishing an exercise brings the next one on.
     */
    const showCurrentGroup = () => {
        const shown = showEveryGroup ? null : groupToShow();
        exerciseGroups.forEach((group) => {
            group.classList.toggle("d-none", shown !== null && group !== shown);
        });
        // The whole workout on show: a summary per exercise instead of its
        // sets, and the workout's own button rather than the log.
        runner.classList.toggle("showing-all", showEveryGroup);
        // An exercise with nothing left to log is done with: the page offers
        // the way back to the calendar instead of another set to log.
        const left = shown
            ? Array.from(shown.querySelectorAll(".perform-step")).some(
                  (step) => !isDone(step)
              )
            : true;
        runner.classList.toggle("exercise-done", !showEveryGroup && !left);
        // Logging follows the exercise on show, so tell the form which it is.
        // An exercise with nothing left to log hands the log to whichever one
        // is next, so the form and the page never disagree.
        if (pickedInput) {
            const aim = shown && left ? shown : groupOf(steps.find((step) => !isDone(step)));
            pickedInput.value = aim ? aim.dataset.exerciseGroup : "";
        }
    };

    /** How far along each exercise is, on its card and in the full list. */
    const paintSummaries = () => {
        exerciseGroups.forEach((group) => {
            const rows = Array.from(group.querySelectorAll(".perform-step"));
            const done = rows.filter(isDone).length;
            const percent = rows.length
                ? Math.round((done / rows.length) * 100)
                : 0;
            // How far along the exercise is, as a line and as a bar.
            const summary = group.querySelector("[data-summary]");
            if (summary) {
                summary.textContent = `${done} of ${rows.length} sets done`;
                summary.classList.toggle("d-none", done === rows.length);
            }
            const progress = group.querySelector("[data-progress]");
            if (progress) {
                progress.classList.toggle("d-none", !done);
                progress.setAttribute("aria-valuenow", String(percent));
                progress.setAttribute(
                    "aria-label",
                    `${done} of ${rows.length} sets done`
                );
                const bar = progress.querySelector("[data-progress-bar]");
                if (bar) {
                    bar.style.width = `${percent}%`;
                    bar.textContent = `${percent}%`;
                }
            }
            // Every set logged: the exercise is done with.
            const badge = group.querySelector("[data-done-badge]");
            if (badge) {
                badge.classList.toggle("d-none", done < rows.length);
            }
        });
    };

    /** The main action logs a set, or starts its timer when it is timed. */
    const paintLogButton = () => {
        if (!logButton) {
            return;
        }
        const step = steps[currentIndex()];
        logButton.textContent =
            step && step.dataset.timed === "true" ? "Start timer" : "Log set";
    };

    const updateProgress = () => {
        const done = steps.filter(isDone).length;
        if (doneCount) {
            doneCount.textContent = String(done);
        }
        if (doneSummary) {
            doneSummary.textContent = `${done} of ${total} sets done.`;
        }
        showCurrentGroup();
        paintSummaries();
        paintLogButton();
    };

    /** Tick a set off; its row carries the state the rest of the page reads. */
    const setDone = (step) => {
        step.dataset.done = "true";
        step.classList.add("done");
        updateProgress();
    };

    /**
     * Show whether the workout itself has been finished. Ticking the last set
     * off finishes it on the server, so the button has to follow along.
     */
    const setFinished = (completed) => {
        finished = completed;
        // The clock stops with the workout, and picks up again if it is
        // reopened.
        stoppedAt = completed ? Date.now() : null;
        if (finishLabel) {
            finishLabel.textContent = completed ? "Reopen workout" : "Complete workout";
        }
        if (finishButton) {
            finishButton.classList.toggle("btn-success", !completed);
            finishButton.classList.toggle("btn-outline-secondary", completed);
        }
        updateProgress();
        paintElapsed();
    };

    const hideRest = () => {
        window.clearInterval(restTimer);
        window.clearTimeout(restHideTimer);
        restTimer = null;
        restHideTimer = null;
        if (restModal) {
            restModal.hide();
        }
    };

    const tickRest = () => {
        // The rest ends at a time on the clock rather than so many ticks in,
        // so a tab that was in the background comes back where it should be.
        const left = Math.ceil((restEndsAt - Date.now()) / 1000);
        if (left > 0) {
            restTime.textContent = formatTime(left);
            return;
        }
        window.clearInterval(restTimer);
        restTimer = null;
        restPanel.classList.add("finished");
        restTime.textContent = "Go";
        // The same two notes as a set timer running out, so the end of the
        // rest is heard without looking at the phone.
        beep(880, 0.12);
        beep(1320, 0.3, 0.16);
        if (navigator.vibrate) {
            navigator.vibrate(300);
        }
        restHideTimer = window.setTimeout(() => {
            hideRest();
            showCurrent();
        }, 800);
    };

    /** Count the rest down, then move on to the next set. */
    const startRest = (seconds, message) => {
        if (!restModal || seconds <= 0) {
            showCurrent();
            return;
        }
        window.clearInterval(restTimer);
        window.clearTimeout(restHideTimer);
        restHideTimer = null;
        restEndsAt = Date.now() + seconds * 1000;
        restTime.textContent = formatTime(seconds);
        restNext.textContent = message || "";
        restPanel.classList.remove("finished");
        restModal.show();
        restTimer = window.setInterval(tickRest, 1000);
    };

    /**
     * Browsers only give a page sound while something is being pressed, which
     * is the moment the timer is started, so the audio is opened up then and
     * kept for the beeps that follow.
     */
    const primeAudio = () => {
        const Context = window.AudioContext || window.webkitAudioContext;
        if (!Context) {
            return null;
        }
        audio = audio || new Context();
        if (audio.state === "suspended") {
            audio.resume();
        }
        return audio;
    };

    /**
     * A beep, made here rather than fetched, so there is nothing to download
     * and it works with the page offline. Sound is a nicety here, and no
     * browser gives it on the same terms, so it never gets in the way of the
     * workout.
     */
    const beep = (pitch, seconds, delay = 0) => {
        try {
            const context = primeAudio();
            if (!context) {
                return;
            }
            const starts = context.currentTime + delay;
            const tone = context.createOscillator();
            const volume = context.createGain();
            tone.type = "sine";
            tone.frequency.value = pitch;
            // Ramped in and out, or the beep starts and ends with a click.
            volume.gain.setValueAtTime(0, starts);
            volume.gain.linearRampToValueAtTime(0.2, starts + 0.01);
            volume.gain.setValueAtTime(0.2, starts + seconds - 0.03);
            volume.gain.linearRampToValueAtTime(0, starts + seconds);
            tone.connect(volume).connect(context.destination);
            tone.start(starts);
            tone.stop(starts + seconds);
        } catch (error) {
            // A browser that will not play ball still gets the countdown.
        }
    };

    /**
     * The time a timed set counts down. What is written in its row is what the
     * set will be logged as, so that goes first; an empty or odd entry falls
     * back to the time the set was built with.
     */
    const timerSeconds = (step, planned) => {
        const input = step && step.querySelector('[name$="-duration"]');
        const typed = input ? input.value.trim() : "";
        const parts = typed.split(":");
        const seconds =
            parts.length === 2
                ? Number(parts[0]) * 60 + Number(parts[1])
                : Number(typed);
        return Number.isFinite(seconds) && seconds > 0
            ? Math.round(seconds)
            : Number(planned) || 0;
    };

    /** Show what the countdown is up to, and which buttons can be pressed. */
    const paintTimer = () => {
        if (timerTime) {
            timerTime.textContent = formatTime(
                Math.max(0, timerLead > 0 ? timerLead : timerLeft)
            );
        }
        if (timerSide) {
            const side = timerSides[timerSideIndex] || "";
            timerSide.textContent = side;
            timerSide.classList.toggle("d-none", !side);
        }
        if (timerStart) {
            timerStart.disabled = timerInterval !== null;
            timerStart.textContent =
                timerInterval === null && timerStarted ? "Continue" : "Start";
        }
        if (timerPause) {
            timerPause.disabled = timerInterval === null;
        }
    };

    const stopCountdown = () => {
        if (timerInterval !== null) {
            window.clearInterval(timerInterval);
            timerInterval = null;
        }
        paintTimer();
    };

    /** The set's time is up, or its last side: tick the set off. */
    const finishTimer = () => {
        stopCountdown();
        timerTime.textContent = "Done";
        // A different sound for the end of the set, so it is not mistaken for
        // another second going by.
        beep(880, 0.12);
        beep(1320, 0.3, 0.16);
        if (navigator.vibrate) {
            navigator.vibrate(300);
        }
        // The set's time is up: the modal goes, and the rep is ticked off the
        // same way logging it by hand does.
        const set = timerStep && timerStep.dataset.set;
        const form = set ? runner.querySelector(`#set-details-${set} form`) : null;
        if (timerModal) {
            timerModal.hide();
        }
        if (form) {
            sendThen(form, { action: "complete" });
        }
    };

    /**
     * Count the timer on by a number of seconds, one at a time: normally the
     * single second a tick is for, or the seconds that went by while the
     * browser was busy or in the background. Only a single second is beeped;
     * a set caught up to its end still sounds as done.
     */
    const advanceTimer = (seconds) => {
        const heard = seconds === 1;
        for (let step = 0; step < seconds; step += 1) {
            // The set's own time waits until the lead-in has been counted
            // off, a second at a time, counted in.
            if (timerLead > 0) {
                timerLead -= 1;
                if (heard) {
                    // Each second counting in gets a tick, and the set's own
                    // time starting gets a different note so it is heard for
                    // what it is.
                    if (timerLead > 0) {
                        beep(660, 0.08);
                    } else {
                        beep(880, 0.12);
                    }
                }
                continue;
            }
            timerLeft -= 1;
            if (timerLeft > 0) {
                continue;
            }
            // A unilateral set counts one side down, then the other: line
            // the next side up and let the same countdown carry on.
            if (timerSideIndex + 1 < timerSides.length) {
                timerSideIndex += 1;
                timerLeft = timerPlanned;
                timerLead = TIMER_LEAD_IN;
                if (heard) {
                    beep(880, 0.12);
                    if (navigator.vibrate) {
                        navigator.vibrate(200);
                    }
                }
                continue;
            }
            finishTimer();
            return;
        }
        paintTimer();
    };

    const tickTimer = () => {
        // A tick can be held back while the page is in the background, so go
        // by the clock: every whole second that has passed is counted off.
        const passed = Math.floor((Date.now() - timerTickAt) / 1000);
        if (passed <= 0) {
            return;
        }
        timerTickAt += passed * 1000;
        advanceTimer(passed);
    };

    /**
     * Start the countdown: a few seconds to get into position the first time,
     * then the set's own time. Continuing after a pause picks up straight away.
     */
    const startCountdown = () => {
        if (!timerModal || !timerStep) {
            return;
        }
        if (timerLeft <= 0) {
            timerLeft = timerPlanned;
        }
        if (timerLeft <= 0) {
            return;
        }
        // Only the first start counts the user in; continuing a paused set
        // gets straight back to its time.
        const countingIn = !timerStarted;
        timerStarted = true;
        timerLead = countingIn ? TIMER_LEAD_IN : 0;
        primeAudio();
        // The first second of the count-in is beeped from here, so every
        // second of it is heard.
        if (countingIn) {
            beep(660, 0.08);
        }
        timerTickAt = Date.now();
        window.clearInterval(timerInterval);
        timerInterval = window.setInterval(tickTimer, 1000);
        paintTimer();
    };

    /** Open the timer on a set, held at its own time until it is started. */
    const openTimer = (step, planned) => {
        if (!timerModal || !step) {
            return;
        }
        stopCountdown();
        timerStep = step;
        timerPlanned = timerSeconds(step, planned);
        timerLeft = timerPlanned;
        timerLead = 0;
        timerStarted = false;
        timerSides = (Number(step.dataset.sides) || 1) > 1 ? TIMER_SIDES : [];
        timerSideIndex = 0;
        const card = groupOf(step);
        const title = card && card.querySelector(".card-title");
        if (timerExercise) {
            timerExercise.textContent = title ? title.textContent.trim() : "";
        }
        paintTimer();
        timerModal.show();
    };

    /**
     * Finish the set early: the timer's elapsed time is what the set is logged
     * as, and the set is ticked off the same way a completed timer is.
     */
    const endTimer = () => {
        const step = timerStep;
        stopCountdown();
        const elapsed = Math.max(0, timerPlanned - timerLeft);
        const input = step && step.querySelector('[name$="-duration"]');
        if (input) {
            input.value = formatTime(elapsed);
        }
        if (timerModal) {
            timerModal.hide();
        }
        if (step && logForm) {
            sendThen(logForm, { action: "end", set: step.dataset.set });
        }
    };

    /** What the server refused, said the same way wherever it is refused. */
    const showErrors = (errors) => {
        window.alert(Object.values(errors || {}).flat().join(" "));
    };

    /** Send one change to the server; a plain post if the fetch does not land. */
    const send = (form, extra = {}) => {
        const body = new URLSearchParams(new FormData(form));
        Object.entries(extra).forEach(([name, value]) => {
            body.set(name, value);
        });
        return fetch(stepsUrl.toString(), {
            method: "POST",
            headers: {
                "X-CSRFToken": csrf ? csrf.value : "",
                "X-Requested-With": "XMLHttpRequest",
                "Content-Type": "application/x-www-form-urlencoded",
            },
            body,
        }).then((response) => {
            if (!response.ok) {
                throw new Error(`Could not save that (${response.status}).`);
            }
            return response.json();
        });
    };

    /**
     * A set has been logged or ticked off on the server: tick its row off here
     * too and move the page on the way it still does without JavaScript.
     */
    const afterLogged = (data) => {
        const logged = steps.find((step) => step.dataset.set === String(data.set));
        if (logged) {
            setDone(logged);
        }
        setFinished(data.finished);
        // An exercise in a superset hands the page on to the next one in its
        // round.
        releasePick(logged);
        updateProgress();
        const next = steps.find((other) => !isDone(other));
        const rest = logged ? Number(logged.dataset.stepRest) || 0 : 0;
        if (next) {
            startRest(rest, "Next set");
        } else {
            showCurrent();
        }
    };

    /** Send one change and put the page in step with what came back. */
    const sendThen = (form, extra) => {
        send(form, extra)
            .then((data) => {
                if (!data.ok) {
                    showErrors(data.errors);
                    return;
                }
                afterLogged(data);
            })
            .catch((error) => {
                window.alert(error.message);
            });
    };

    runner.addEventListener("submit", (event) => {
        const form = event.target.closest(".perform-log");
        if (!form) {
            return;
        }
        event.preventDefault();
        // Logging a set starts the rest after it, so open the audio here
        // while the press is going on, ready for the beep when it ends.
        primeAudio();
        // A timed set is counted down rather than logged by hand: start its
        // timer, which logs the set as complete when it runs out.
        const step = steps[currentIndex()];
        const timerTrigger = step && step.querySelector("[data-timer]");
        if (step && step.dataset.timed === "true" && timerTrigger) {
            openTimer(step, timerTrigger.getAttribute("data-timer"));
            startCountdown();
            return;
        }
        // The server logs the first set still to do, not the row the button was
        // tapped on, so tick off whichever set came back.
        sendThen(form);
    });

    /** The link that opens every exercise, and the names that pick one. */
    if (showAll) {
        showAll.addEventListener("click", (event) => {
            event.preventDefault();
            setShowEveryGroup(!showEveryGroup);
            showCurrentGroup();
        });
    }

    runner.addEventListener("click", (event) => {
        const pick = event.target.closest("[data-pick]");
        if (!pick) {
            return;
        }
        event.preventDefault();
        pickedGroup = pick.closest("[data-exercise-group]");
        setShowEveryGroup(false);
        showCurrent();
    });

    /**
     * A set's own menu: delete it, put it back to do, or add another like it.
     * Each one changes the table's shape, so the page comes back from the
     * server showing the change rather than being patched up here.
     */
    runner.addEventListener("click", (event) => {
        const action = event.target.closest("[name='action'][value]");
        const form = action && action.closest("form");
        if (!form) {
            return;
        }
        event.preventDefault();
        const name = action.getAttribute("value");
        send(form, { action: name })
            .then((data) => {
                if (!data.ok) {
                    showErrors(data.errors);
                    return;
                }
                // The new set makes the table taller, so the page comes back
                // from the server. Keep the same exercise on show afterwards.
                const group = form.closest("[data-exercise-group]");
                if (name === "add" && group) {
                    const url = new URL(window.location.href);
                    url.searchParams.set("entry", group.dataset.exerciseGroup);
                    window.location.replace(url.toString());
                    return;
                }
                window.location.reload();
            })
            .catch((error) => {
                window.alert(error.message);
            });
    });

    runner.addEventListener("click", (event) => {
        // The exercise on show is finished: go back to the whole workout, where
        // the next one is waiting.
        if (event.target.closest(".perform-complete-exercise")) {
            event.preventDefault();
            pickedGroup = null;
            setShowEveryGroup(true);
            showCurrentGroup();
            return;
        }
        const step = event.target.closest(".perform-step");
        const prev = event.target.closest(".js-perform-prev");
        const next = event.target.closest(".js-perform-next");
        if (prev || next) {
            const index = Math.min(Math.max(currentIndex() + (next ? 1 : -1), 0), steps.length - 1);
            const target = steps[index];
            steps.forEach((other) => other.classList.remove("current"));
            target.classList.add("current");
            target.scrollIntoView({ block: "center" });
            return;
        }
        if (event.target.closest(".js-rest-skip")) {
            hideRest();
            showCurrent();
            return;
        }
        if (event.target.closest(".js-rest-more")) {
            // More time on the clock, and the countdown picked back up if the
            // rest had already finished.
            restEndsAt = Math.max(restEndsAt, Date.now()) + 15 * 1000;
            window.clearTimeout(restHideTimer);
            restHideTimer = null;
            restPanel.classList.remove("finished");
            restTime.textContent = formatTime(
                Math.ceil((restEndsAt - Date.now()) / 1000)
            );
            if (restTimer === null) {
                restTimer = window.setInterval(tickRest, 1000);
            }
        }
    });

    /**
     * The timer for a timed set: its row opens it, and the modal counts the
     * set's time down, pauses it, or ends it early.
     */
    runner.addEventListener("click", (event) => {
        const trigger = event.target.closest("[data-timer]");
        if (trigger) {
            event.preventDefault();
            openTimer(
                trigger.closest(".perform-step"),
                trigger.getAttribute("data-timer")
            );
            return;
        }
        if (event.target.closest("[data-timer-start]")) {
            startCountdown();
            return;
        }
        if (event.target.closest("[data-timer-pause]")) {
            stopCountdown();
            return;
        }
        if (event.target.closest("[data-timer-end]")) {
            endTimer();
        }
    });

    // Tapping a closed row opens it; the tick button still does its own thing.
    runner.addEventListener("click", (event) => {
        const step = event.target.closest(".perform-step");
        if (
            !step ||
            event.target.closest("button, form, a, input, label, summary")
        ) {
            return;
        }
        steps.forEach((other) => other.classList.remove("current"));
        step.classList.add("current");
        updateProgress();
    });

    steps.forEach((step) => {
        const nav = step.querySelector(".perform-nav");
        if (nav) {
            nav.classList.remove("d-none");
        }
    });
    hideRest();
    showCurrent();
    rememberShowAll();
    paintShowAll();
    if (wantsComments) {
        const comments = document.getElementById("comments");
        if (comments) {
            comments.scrollIntoView({ block: "start" });
        }
    }

    // The workout's clock, ticking while it is going on.
    if (elapsed && startedAt !== null) {
        paintElapsed();
        window.setInterval(paintElapsed, 1000);
    }

    /**
     * The browser holds timers back in a background tab, so when the page is
     * back in front, put every one of them where the clock says it should be.
     */
    const catchUpTimers = () => {
        if (document.visibilityState === "hidden") {
            return;
        }
        paintElapsed();
        if (restTimer !== null) {
            tickRest();
        }
        if (timerInterval !== null) {
            tickTimer();
        }
    };

    document.addEventListener("visibilitychange", catchUpTimers);
    window.addEventListener("focus", catchUpTimers);

    // Keep the screen on while a workout is being done.
    if (navigator.wakeLock) {
        navigator.wakeLock.request("screen").catch(() => {});
    }
}

window.addEventListener("DOMContentLoaded", initTheme);
window.addEventListener("DOMContentLoaded", initCalendarDragAndDrop);
window.addEventListener("DOMContentLoaded", initSavedWorkoutPicker);
window.addEventListener("DOMContentLoaded", initBusyForms);
window.addEventListener("DOMContentLoaded", initAddPlannedModal);
window.addEventListener("DOMContentLoaded", initCalendarStickyHeader);
window.addEventListener("DOMContentLoaded", initExerciseFormset);
window.addEventListener("DOMContentLoaded", initWorkoutRunner);
window.addEventListener("load", initHeartRateCharts);
window.addEventListener("load", initSite);