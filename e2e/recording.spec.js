import { expect, test } from '@playwright/test'

async function installCaptureMocks(page, { rejectCapture = false } = {}) {
    await page.addInitScript(shouldReject => {
        window.__captureConstraints = null
        window.__recorder = null
        window.__captureTracks = []

        class FakeTrack extends EventTarget {
            constructor(settings = {}) {
                super()
                this.settings = settings
                this.stopped = false
            }

            getSettings() {
                return this.settings
            }

            stop() {
                this.stopped = true
                this.dispatchEvent(new Event('ended'))
            }
        }

        const videoTrack = new FakeTrack({ width: 1280, height: 720, frameRate: 30 })
        const audioTrack = new FakeTrack()
        const tracks = [videoTrack, audioTrack]
        window.__captureTracks = tracks
        const stream = {
            getTracks: () => tracks,
            getVideoTracks: () => [videoTrack]
        }

        Object.defineProperty(navigator, 'mediaDevices', {
            configurable: true,
            value: {
                getDisplayMedia: async constraints => {
                    window.__captureConstraints = constraints
                    if (shouldReject) throw new Error('Permission denied')
                    return stream
                }
            }
        })

        window.MediaRecorder = class extends EventTarget {
            static isTypeSupported(type) {
                return type === 'video/webm;codecs=vp9,opus'
            }

            constructor(capturedStream, options) {
                super()
                this.stream = capturedStream
                this.options = options
                this.mimeType = options.mimeType
                this.state = 'inactive'
                window.__recorder = this
            }

            start() {
                this.state = 'recording'
            }

            stop() {
                this.state = 'inactive'
            }
        }
    }, rejectCapture)
}

test('records through the UI and downloads one WebM when stopped', async ({ page }) => {
    await installCaptureMocks(page)
    await page.goto('/')

    await page.getByRole('button', { name: 'RECORD' }).click()
    await expect(page.getByRole('button', { name: 'STOP' })).toBeVisible()
    await expect.poll(() => page.evaluate(() => window.__recorder !== null)).toBe(true)
    expect(await page.evaluate(() => window.__captureConstraints)).toEqual({
        video: { frameRate: { ideal: 60, max: 60 } },
        audio: true,
        systemAudio: 'include'
    })

    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('button', { name: 'STOP' }).click()
    await page.evaluate(() => {
        const dataEvent = new Event('dataavailable')
        Object.defineProperty(dataEvent, 'data', { value: new Blob(['e2e recording']) })
        window.__recorder.dispatchEvent(dataEvent)
        window.__recorder.dispatchEvent(new Event('stop'))
    })

    const download = await downloadPromise
    expect(download.suggestedFilename()).toMatch(/^snapkeep-record-\d{8}-\d{6}\.webm$/)
    await expect(page.getByRole('button', { name: 'RECORD' })).toBeVisible()
    expect(await page.evaluate(() => window.__captureTracks.every(track => track.stopped))).toBe(true)
})

test('shows a permission error and returns to the idle button', async ({ page }) => {
    await installCaptureMocks(page, { rejectCapture: true })
    await page.goto('/')

    await page.getByRole('button', { name: 'RECORD' }).click()

    await expect(page.getByRole('alert')).toHaveText(
        'Unable to start screen recording: Permission denied'
    )
    await expect(page.getByRole('button', { name: 'RECORD' })).toBeVisible()
})
