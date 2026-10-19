# SplitKharcha API

Express + TypeScript REST API. Week 1 ships a health check, environment validation, and error-handling conventions. Business features start in Week 2.

## Local setup

1. Copy environment defaults:

   ```bash
   cp .env.example .env
   ```

2. Install dependencies from the repository root:

   ```bash
   npm install
   ```

3. Run the API:

   ```bash
   npm run dev
   ```

   Health check: `GET http://localhost:3001/api/health`

## Tests

```bash
npm test
```

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Watch mode with `tsx` |
| `npm test` | Vitest + Supertest |
| `npm run lint` | ESLint |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run build` | Compile to `dist/` |
