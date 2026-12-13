// Aviso sonoro de mensaje nuevo: dos notas cortas, generadas en el navegador (sin archivo).
let ctx: AudioContext | null = null

export function playMessageSound() {
  try {
    ctx ??= new AudioContext()
    // El navegador solo deja sonar después de algún clic o tecla en la página.
    if (ctx.state === 'suspended') void ctx.resume()
    const t0 = ctx.currentTime
    const note = (freq: number, at: number) => {
      const osc = ctx!.createOscillator()
      const gain = ctx!.createGain()
      osc.type = 'sine'
      osc.frequency.value = freq
      gain.gain.setValueAtTime(0.0001, t0 + at)
      gain.gain.exponentialRampToValueAtTime(0.16, t0 + at + 0.015)
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + at + 0.32)
      osc.connect(gain).connect(ctx!.destination)
      osc.start(t0 + at)
      osc.stop(t0 + at + 0.34)
    }
    note(880, 0)
    note(1318.5, 0.11)
  } catch {
    /* sin audio: no pasa nada */
  }
}
