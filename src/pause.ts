// Pausa animazioni (tasto P): ferma animazioni e transizioni CSS, video e GSAP se c'è,
// così si può commentare uno stato preciso della pagina. Alla ripresa riparte solo ciò che avevo fermato io.

const STYLE_ID = "live-comments-pause"
let stopped: { anims: Animation[]; videos: HTMLVideoElement[]; gsap: boolean } | null = null

type Gsap = { globalTimeline: { pause(): void; resume(): void; paused(): boolean } }

export function setPaused(on: boolean) {
  if (on && !stopped) {
    const style = document.createElement("style")
    style.id = STYLE_ID
    style.textContent = "*,*::before,*::after{animation-play-state:paused!important;transition:none!important}"
    document.head.append(style)
    const anims = document.getAnimations().filter((a) => a.playState === "running")
    anims.forEach((a) => a.pause())
    const videos = [...document.querySelectorAll("video")].filter((v) => !v.paused)
    videos.forEach((v) => v.pause())
    const gsap = (window as unknown as { gsap?: Gsap }).gsap
    const gsapRunning = !!gsap && !gsap.globalTimeline.paused()
    if (gsapRunning) gsap!.globalTimeline.pause()
    stopped = { anims, videos, gsap: gsapRunning }
  } else if (!on && stopped) {
    document.getElementById(STYLE_ID)?.remove()
    stopped.anims.forEach((a) => a.play())
    stopped.videos.forEach((v) => void v.play().catch(() => {}))
    if (stopped.gsap) (window as unknown as { gsap?: Gsap }).gsap?.globalTimeline.resume()
    stopped = null
  }
}
