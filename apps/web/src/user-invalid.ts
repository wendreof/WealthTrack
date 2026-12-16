const flagged = new WeakSet<Element>()
const announced = new WeakSet<Element>()
let installed = false
let announcer: HTMLDivElement | null = null
let announceTimer = 0
let announcedField: Element | null = null

function linkError(el: HTMLElement, shown: boolean) {
  const errorId = el.dataset.error
  if (!errorId) return
  const ids = (el.getAttribute("aria-describedby") || "")
    .split(/\s+/)
    .filter((id) => id && id !== errorId)
  if (shown) ids.push(errorId)
  if (ids.length) el.setAttribute("aria-describedby", ids.join(" "))
  else el.removeAttribute("aria-describedby")
}

function spokenText(node: Node) {
  const copy = node.cloneNode(true) as HTMLElement
  copy.querySelectorAll("[aria-hidden='true']").forEach((n) => n.remove())
  copy.querySelectorAll("[role='img'][aria-label]").forEach((n) => {
    n.replaceWith(`${n.getAttribute("aria-label")}: `)
  })
  return (copy.textContent || "").replace(/\s+/g, " ").trim()
}

function announceError(el: HTMLElement) {
  const error = document.getElementById(el.dataset.error || "")
  if (!error || !announcer) return
  const labelEl = "labels" in el ? (el as HTMLInputElement).labels?.[0] : undefined
  const label = labelEl ? `${spokenText(labelEl)}: ` : ""
  window.clearTimeout(announceTimer)
  announcer.textContent = ""
  announcedField = el
  announceTimer = window.setTimeout(() => {
    if (announcer) announcer.textContent = label + spokenText(error)
  }, 500)
}

function isField(el: EventTarget | null): el is HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement {
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement
}

function syncAria(el: EventTarget | null, announce = false) {
  if (!isField(el)) return
  const invalid = el.matches(":user-invalid")
  if (invalid) {
    if (announce && !announced.has(el)) {
      announceError(el)
      announced.add(el)
    }
    el.setAttribute("aria-invalid", "true")
    linkError(el, true)
    flagged.add(el)
    return
  }
  if (flagged.has(el) || el.getAttribute("aria-invalid") !== "true") {
    el.setAttribute("aria-invalid", "false")
    linkError(el, false)
    flagged.delete(el)
    announced.delete(el)
    if (announcedField === el && announcer) {
      window.clearTimeout(announceTimer)
      announcer.textContent = ""
    }
  }
}

export function installUserInvalid() {
  document.querySelectorAll("input, select, textarea").forEach((el) => syncAria(el))
  if (installed) return
  installed = true
  announcer = document.createElement("div")
  announcer.setAttribute("aria-live", "polite")
  announcer.className = "visually-hidden"
  document.body.append(announcer)
  document.addEventListener("blur", (e) => syncAria(e.target, true), true)
  document.addEventListener("input", (e) => {
    if (e.target instanceof Element && e.target.hasAttribute("aria-invalid")) syncAria(e.target)
  })
  document.addEventListener("invalid", (e) => {
    if (e.target instanceof Element) announced.add(e.target)
    syncAria(e.target)
  }, true)
}
