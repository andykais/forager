<script lang="ts">
  import type { BrowseController } from '../controller.ts'
  import * as contexts from '$lib/contexts/index.ts'

  // TODO wire this into settings
  let show_controls = $state<boolean>(false);
  let is_fullscreen = $state(false)

  const refresh_fullscreen_state = () => {
    is_fullscreen = document.fullscreenElement === fullscreen_container
  }

  const controller = contexts.controller.get<BrowseController>()
  let paused = $state(false)

  const media_fit_classes = $derived.by(() => {
    if (controller.runes.settings.ui.media_view.fit.mode === 'original') {
      return 'w-auto h-auto max-w-full max-h-full'
    }

    if (controller.runes.settings.ui.media_view.fit.edge === 'width') {
      return 'w-full h-auto max-h-full'
    }

    return 'h-full w-auto max-w-full'
  })

  controller.keybinds.component_listen({
    Escape: () => {
      if (document.fullscreenElement === fullscreen_container) {
        document.exitFullscreen()
        return
      }
      dialog.close()
      controller.runes.media_selections.close_media()
    },
    PlayPauseMedia: () => {
      paused = !paused
    },
    NextVideoFrame: e => on_video_frame_key(e.detail.data.keyboard_event, 1, 1),
    PrevVideoFrame: e => on_video_frame_key(e.detail.data.keyboard_event, -1, 1),
    FastForwardVideo: e => on_video_frame_key(e.detail.data.keyboard_event, 1, 2),
    RewindVideo: e => on_video_frame_key(e.detail.data.keyboard_event, -1, 2),
    OpenMedia: () => {
      /*
      // TODO we need to be aware of the focus when making this call. Currently this will take over hitting "Enter" on the search bar
      media_selections.open_media()
      */
    },
    ToggleMediaControls: async () => {
      show_controls = !show_controls
    },
    ToggleFitMedia: async () => {
      const updated_mode = controller.runes.settings.ui.media_view.fit.mode === 'original'
        ? 'fill'
        : 'original'
      controller.runes.settings.set('ui.media_view.fit.mode', updated_mode)
    },
    ToggleFullScreen: async e => {
      if (!dialog.open || !controller.runes.media_selections.current_selection.show) return
      e.detail.data.keyboard_event.preventDefault()

      if (document.fullscreenElement === fullscreen_container) {
        await document.exitFullscreen()
      } else {
        await fullscreen_container.requestFullscreen()
      }
    },
    CopyMedia: async () => {
      if (controller.runes.media_selections.current_selection.media_response) {
        if (controller.runes.media_selections.current_selection.media_response.media_type === 'media_file') {
          await navigator.clipboard.writeText(controller.runes.media_selections.current_selection.media_response.media_file.filepath)
        }
      }
    },
  })

  controller.keybinds.component_listen_release({
    NextVideoFrame: () => stop_video_hold(),
    PrevVideoFrame: () => stop_video_hold(),
    FastForwardVideo: () => stop_video_hold(),
    RewindVideo: () => stop_video_hold(),
  })

  // while a video hold is active, Shift switches between normal and double speed
  const HOLD_SHIFT_PLAYBACK_RATE = 2
  $effect(() => {
    const on_shift = (e: KeyboardEvent) => {
      if (e.key !== 'Shift' || !video_hold) return
      set_video_hold_rate(e.type === 'keydown' ? HOLD_SHIFT_PLAYBACK_RATE : 1)
    }
    window.addEventListener('keydown', on_shift)
    window.addEventListener('keyup', on_shift)
    return () => {
      window.removeEventListener('keydown', on_shift)
      window.removeEventListener('keyup', on_shift)
    }
  })

  function current_video() {
    const media_response = controller.runes.media_selections.current_selection.media_response
    if (!dialog.open || !video_element) return
    if (media_response?.media_type !== 'media_file') return
    if (media_response.media_file.media_type !== 'VIDEO') return

    const { framerate, duration } = media_response.media_file
    if (!(framerate > 0)) {
      throw new Error(`Cannot step frames on media reference ${media_response.media_reference.id} with framerate ${framerate}`)
    }
    return { element: video_element, framerate, duration }
  }

  // A tap steps a single frame. Once the key starts repeating (it is being held), the video plays in that direction until the key is released
  function on_video_frame_key(keyboard_event: KeyboardEvent, direction: 1 | -1, hold_playback_rate: number) {
    // Some platforms send a fresh (non-repeat) keydown for a held key when a modifier is pressed or released mid-hold.
    // That is not a new tap, so it must not step a frame (which would pause the hold). Shift speed changes are handled separately
    if (video_hold) return

    if (!keyboard_event.repeat) {
      step_video_frame(direction)
    } else if (!video_hold) {
      start_video_hold(direction, hold_playback_rate)
    }
  }

  // browsers have no native frame stepping, so we derive frame boundaries from the framerate ffprobe reported.
  // Like mpv, stepping a frame pauses playback.
  function step_video_frame(direction: 1 | -1) {
    const video = current_video()
    if (!video) return
    const { element, framerate, duration } = video

    element.pause()
    paused = true

    const last_frame_index = Math.max(0, Math.ceil(duration * framerate) - 1)
    const current_frame_index = get_frame_index(element.currentTime, framerate)
    const target_frame_index = Math.min(Math.max(current_frame_index + direction, 0), last_frame_index)
    seek_to_frame(element, target_frame_index, framerate, duration)
  }

  function get_frame_index(media_time: number, framerate: number) {
    // a small tolerance keeps float error from placing a frame boundary timestamp in the previous frame
    return Math.floor(media_time * framerate + FRAME_INDEX_TOLERANCE)
  }

  function seek_to_frame(element: HTMLVideoElement, frame_index: number, framerate: number, duration: number) {
    // seek to the middle of the target frame so the browser cannot round onto a neighboring frame
    element.currentTime = Math.min((frame_index + 0.5) / framerate, duration)
  }

  interface ReverseVideoHold {
    direction: 'reverse'
    element: HTMLVideoElement
    animation_frame: number
    playback_rate: number
    // reverse playback position is computed from this anchor, which moves whenever the playback rate changes
    anchor_wall_time: number
    anchor_media_time: number
  }
  type VideoHold =
    | { direction: 'forward', element: HTMLVideoElement }
    | ReverseVideoHold
  let video_hold: VideoHold | null = null

  function start_video_hold(direction: 1 | -1, playback_rate: number) {
    const video = current_video()
    if (!video) return
    const { element, framerate, duration } = video

    if (direction === 1) {
      element.playbackRate = playback_rate
      element.play()
      paused = false
      video_hold = { direction: 'forward', element }
      return
    }

    // Chromium and Firefox do not support negative playback rates, so reverse playback seeks backwards in step with the wall clock.
    // Seeks are skipped while the previous one is still decoding, which drops frames rather than falling behind real time
    element.pause()
    paused = true
    const hold: ReverseVideoHold = {
      direction: 'reverse',
      element,
      animation_frame: 0,
      playback_rate,
      anchor_wall_time: performance.now(),
      anchor_media_time: element.currentTime,
    }
    const tick = () => {
      if (video_hold !== hold) return
      if (element !== video_element || !dialog.open) {
        stop_video_hold()
        return
      }
      if (!element.seeking) {
        const target_frame_index = Math.max(0, get_frame_index(get_reverse_media_time(hold), framerate))
        if (target_frame_index !== get_frame_index(element.currentTime, framerate)) {
          seek_to_frame(element, target_frame_index, framerate, duration)
        }
      }
      hold.animation_frame = requestAnimationFrame(tick)
    }
    video_hold = hold
    hold.animation_frame = requestAnimationFrame(tick)
  }

  function get_reverse_media_time(hold: ReverseVideoHold) {
    const elapsed_seconds = (performance.now() - hold.anchor_wall_time) / 1000
    return hold.anchor_media_time - elapsed_seconds * hold.playback_rate
  }

  function set_video_hold_rate(playback_rate: number) {
    if (!video_hold) return
    if (video_hold.direction === 'forward') {
      video_hold.element.playbackRate = playback_rate
      return
    }
    video_hold.anchor_media_time = get_reverse_media_time(video_hold)
    video_hold.anchor_wall_time = performance.now()
    video_hold.playback_rate = playback_rate
  }

  function stop_video_hold() {
    if (!video_hold) return
    const hold = video_hold
    video_hold = null

    if (hold.direction === 'reverse') {
      cancelAnimationFrame(hold.animation_frame)
      return
    }
    hold.element.playbackRate = 1
    if (hold.element === video_element) {
      hold.element.pause()
      paused = true
    }
  }
  const FRAME_INDEX_TOLERANCE = 0.01

  let filmstrip_thumbnails
  let filmstrip_height = 50

  $effect(() => {
    if (!dialog.open && controller.runes.media_selections.current_selection.show) {
      dialog.show()
    }
  })

  function video_loader(node: HTMLVideoElement) {
    return {
      update(_video_source_url: string) {
        animation_progress = 0
        node.load()
      }
    }
  }

  let media_url = $derived.by(() => {
    if (controller.runes.media_selections.current_selection.media_response?.media_type !== 'media_file') {
      return
    }
    return `/files/media_file/${controller.runes.media_selections.current_selection.media_response.media_reference.id}`
  })
  $effect(() => {
    if (media_url) {
      animation_progress = 0
    }
  })


  let dialog: HTMLDialogElement
  let video_element: HTMLVideoElement | undefined = $state()
  let fullscreen_container: HTMLDivElement
  let animation_width = $state(0)
  let animation_progress = $state(0)
</script>


<dialog
  class="absolute w-full z-10 outline-none"
  style="height: {is_fullscreen ? '100dvh' : `${controller.runes.dimensions.heights.media_list}px`};"
  bind:this={dialog}
  onclose={() => {
    refresh_fullscreen_state()
    controller.runes.media_selections.close_media()
  }}>
  <div class="flex items-center justify-center"
  bind:this={fullscreen_container}
  style="height: {is_fullscreen ? '100dvh' : `${controller.runes.dimensions.heights.media_list}px`};"
  >
    {#if controller.runes.media_selections.current_selection.show && controller.runes.media_selections.current_selection.media_response}
      {#if controller.runes.media_selections.current_selection.media_response.media_type === 'media_file'}
        {#if controller.runes.media_selections.current_selection.media_response.media_file.media_type === 'IMAGE'}
          <img
            class="object-contain {media_fit_classes}"
            src={media_url} alt="">
        {:else if controller.runes.media_selections.current_selection.media_response.media_file.media_type === 'VIDEO'}
          <video
            bind:this={video_element}
            bind:clientWidth={animation_width}
            class="object-contain outline-none {media_fit_classes}"
            autoplay
            loop
            bind:paused
            bind:currentTime={animation_progress}
            controls={show_controls}
            use:video_loader={media_url}
            >
            <source src={media_url}>
            <track kind="captions"/> <!-- this exists purely to quiet down an A11y rule -->
          </video>
          <progress
            class="w-full h-1 absolute bottom-0"
            style="width: {animation_width}px"
            max={controller.runes.media_selections.current_selection.media_response.media_file.duration} value={animation_progress}></progress>
          {#if controller.runes.settings.ui.media_view.filmstrip.enabled}
            <div class="w-full flex flex-row justify-center gap-1 overflow-x-scroll" style="height: {controller.runes.settings.ui.media_view.filmstrip.thumbnail_size}px;">
              {#each controller.runes.media_selections.current_selection.thumbnails.results as thumbnail, index (thumbnail.id)}
                <div class="h-full">
                  <img class="h-full" src="/files/thumbnail/{controller.runes.media_selections.current_selection.media_response.media_reference.id}?index={index}" alt="Thumbnail {index}"></div>
              {/each}
            </div>
          {/if}
        {:else if controller.runes.media_selections.current_selection.media_response.media_file.media_type === 'AUDIO'}
          <img
            class="object-contain {media_fit_classes}"
            src="/files/thumbnail/{controller.runes.media_selections.current_selection.media_response.media_reference.id}" alt="Audio thumbnail">
          <audio
            autoplay
            loop
          >
            <source src={media_url}>
          </audio>
        {/if}
      {:else}
        unhandled media type {controller.runes.media_selections.current_selection.media_response.media_type}
      {/if}
    {/if}
  </div>
</dialog>

<svelte:document on:fullscreenchange={refresh_fullscreen_state} />

<style>
  dialog {
    background-color: hsl(100 0% 0% / 45%);
  }

  progress {
    background-color: initial;
    -webkit-appearence:none;
  }
  progress::-webkit-progress-bar {
    background-color: initial;
  }
  progress::-webkit-progress-value {
    background-color: white;
  }
  progress::-moz-progress-bar {
    background-color: white;
  }
</style>
