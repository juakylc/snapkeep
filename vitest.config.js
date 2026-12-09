import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react-swc'

export default defineConfig({
    plugins: [react()],
    test: {
        environment: 'jsdom',
        include: ['src/**/*.test.{js,jsx}'],
        restoreMocks: true,
        clearMocks: true,
        coverage: {
            provider: 'v8',
            include: ['src/hooks/useScreenRecording.js'],
            reporter: ['text', 'html'],
            thresholds: {
                branches: 100,
                functions: 100,
                lines: 100,
                statements: 100
            }
        }
    }
})
