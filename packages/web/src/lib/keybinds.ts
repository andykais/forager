import { onMount } from 'svelte'
import type { Config } from '$lib/server/config.ts'


type KeybindAction =
  | 'OpenMedia'
  | 'Escape'
  | 'Search'
  | 'AddTag'
  | 'PrevMedia'
  | 'NextMedia'
  | 'PrevTagSuggestion'
  | 'NextTagSuggestion'
  | 'CopyMedia'
  | 'ToggleFitMedia'
  | 'ToggleFullScreen'
  | 'PlayPauseMedia'
  | 'ToggleVideoMute'
  | 'NextVideoFrame'
  | 'PrevVideoFrame'
  | 'FastForwardVideo'
  | 'RewindVideo'
  | 'ToggleMediaControls'
  | 'ToggleSidebar'
  | 'Star0'
  | 'Star1'
  | 'Star2'
  | 'Star3'
  | 'Star4'
  | 'Star5'

interface KeybindActionEventDetail {
  data: { keyboard_event: KeyboardEvent }
}
type KeybindActionEvent = CustomEvent<KeybindActionEventDetail>
type KeybindActionListener = (e: KeybindActionEvent) => void
type KeybindReleaseListener = () => void

export class Keybinds {
  public emitter: EventTarget
  public disabled: boolean
  #keybind_mapper: Map<string, KeybindAction> | undefined
  // keyed by KeyboardEvent.code, so releasing a modifier before the key still releases the action the key started
  #held_actions = new Map<string, KeybindAction>()
  #config: Config | undefined

  // this function is for some user ergonomics.
  // It makes sure the user defined key order (Ctrl-Shift-Alt-S) matches the way we grab keybinds internally
  // (same order, replace common mispellings like Control -> Ctrl)
  #get_keybind_code(code: string) {
    const keycodes = code
      .split('-')
      .map(part => {
        const normalized_part = part
          .replace('Control', 'Ctrl')
          .replace('Spacebar', 'Space')
          .replace('Key', '')
        if (normalized_part === ' ') return 'Space'
        if (normalized_part === 'Esc') return 'Escape'
        return normalized_part
      })

    const order_preference = ['Ctrl', 'Shift', 'Alt']
    keycodes.sort((a, b) => {
      return order_preference.indexOf(b) - order_preference.indexOf(a)
    })

    return keycodes.join('-')
  }


  #focused_on_editable_element = () => {
    const active_element = document.activeElement
    if (!active_element) return false

    if (active_element instanceof HTMLInputElement) return true
    if (active_element instanceof HTMLTextAreaElement) return true
    if (active_element instanceof HTMLSelectElement) return true
    return active_element.hasAttribute('contenteditable')
  }


  public constructor(config: Config) {
    this.emitter = new EventTarget()
    this.disabled = false
    this.#config = config

    this.#keybind_mapper = new Map<string, KeybindAction>()
    for (const [keyboard_action, keyboard_shortcuts] of Object.entries(this.#config.web.shortcuts)) {
      for (const keyboard_shortcut of keyboard_shortcuts) {
        this.#keybind_mapper.set(this.#get_keybind_code(keyboard_shortcut), keyboard_action as KeybindAction)
      }
    }
  }

  public component_listen(handlers: Partial<Record<KeybindAction, KeybindActionListener>>) {
    onMount(() => {
      for (const [keybind_event, handler] of Object.entries(handlers)) {
        this.listen(keybind_event as KeybindAction, handler)
      }

      return () => {
        for (const [keybind_event, handler] of Object.entries(handlers)) {
          this.remove_listener(keybind_event as KeybindAction, handler)
        }
      }
    })
  }

  // release handlers fire when the key that triggered an action is released (or the window loses focus)
  public component_listen_release(handlers: Partial<Record<KeybindAction, KeybindReleaseListener>>) {
    onMount(() => {
      for (const [keybind_event, handler] of Object.entries(handlers)) {
        this.emitter.addEventListener(`release:${keybind_event}`, handler)
      }

      return () => {
        for (const [keybind_event, handler] of Object.entries(handlers)) {
          this.emitter.removeEventListener(`release:${keybind_event}`, handler)
        }
      }
    })
  }

  public listen(event: KeybindAction, handler: KeybindActionListener) {
    this.emitter.addEventListener(event, handler as EventListener)
    return handler
  }

  public remove_listener(event: KeybindAction, handler: KeybindActionListener) {
    this.emitter.removeEventListener(event, handler as EventListener)
  }

  public handler = (e: KeyboardEvent) => {
    if (this.disabled) return
    if (!this.#keybind_mapper) return
    if (this.#focused_on_editable_element()) return

    const last_keycode = e.code
      .replace('Shift', '')
      .replace('Shift', '')
      .replace('Control', '')
      .replace('Alt', '')
      .replace('Key', '')

    const keys_down: string[] = []
    if (e.ctrlKey) keys_down.push('Ctrl')
    if (e.shiftKey) keys_down.push('Shift')
    if (e.altKey) keys_down.push('Alt')
    keys_down.push(last_keycode)
    const code = this.#get_keybind_code(keys_down.join('-'))
    const action = this.#keybind_mapper.get(code)
    if (action) {
      this.#held_actions.set(e.code, action)
      this.emitter.dispatchEvent(new CustomEvent(action, {
        detail: {
          data: { keyboard_event: e }
        }
      }))
    }
  }

  public release_handler = (e: KeyboardEvent) => {
    const action = this.#held_actions.get(e.code)
    if (!action) return
    this.#held_actions.delete(e.code)
    this.emitter.dispatchEvent(new CustomEvent(`release:${action}`))
  }

  // keyup events never arrive for keys held while the window loses focus
  public release_all_handler = () => {
    const actions = [...this.#held_actions.values()]
    this.#held_actions.clear()
    for (const action of actions) {
      this.emitter.dispatchEvent(new CustomEvent(`release:${action}`))
    }
  }

  public disable() {
    this.disabled = true
  }

  public enable() {
    this.disabled = false
  }
}
