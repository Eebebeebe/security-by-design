import type { ErrorRequestHandler, RequestHandler } from 'express';
import { AppError, NotFoundError } from '../errors.js';

/** Unbekannte API-Routen -> saubere 404 im einheitlichen Fehlerformat. */
export const apiNotFound: RequestHandler = (_req, _res, next) => {
  next(new NotFoundError('Endpunkt'));
};

/**
 * Client-Fehler aus Express/Body-Parser (http-errors-Stil): ganzzahliges `status`/`statusCode`
 * zwischen 400 und 499. Beispiele: kaputtes JSON (400), zu großer Body (413), unbekannter
 * Zeichensatz (415), fehlerhafte Prozent-Kodierung im Pfad wie `/api/products/%E0%A4%A`
 * (URIError mit Status 400 aus dem Router).
 */
interface ClientError {
  status: number;
  type?: unknown;
}
function asClientError(err: unknown): ClientError | undefined {
  if (typeof err !== 'object' || err === null) return undefined;
  const { status, statusCode, type } = err as Record<string, unknown>;
  const s = status ?? statusCode;
  if (typeof s !== 'number' || !Number.isInteger(s) || s < 400 || s > 499) return undefined;
  return { status: s, type };
}

/** Feste, sichere Antworten je Status – die Original-Meldung (enthält ggf. Eingaben) geht nie raus. */
function clientErrorResponse(status: number): { code: string; message: string } {
  if (status === 413) return { code: 'PAYLOAD_TOO_LARGE', message: 'Anfrage zu groß.' };
  if (status === 415) {
    return {
      code: 'UNSUPPORTED_MEDIA_TYPE',
      message: 'Format der Anfrage wird nicht unterstützt.',
    };
  }
  if (status === 400) {
    return { code: 'MALFORMED_REQUEST', message: 'Anfrage konnte nicht gelesen werden.' };
  }
  return { code: 'CLIENT_ERROR', message: 'Anfrage abgelehnt.' };
}

/**
 * Zentrale Fehlerbehandlung.
 *  - Bekannte Fehler (AppError) -> definierter Status + stabiler Code + sichere Meldung
 *  - Client-Fehler aus Express/Body-Parser (status 4xx: kaputtes JSON, zu groß, kaputte
 *    Prozent-Kodierung im Pfad) -> derselbe 4xx-Status, generische Meldung, Log auf warn
 *  - alles andere -> 500 mit generischer Meldung; Stacktrace NUR ins Log, nie zum Client
 * Der Client bekommt immer die requestId, damit Support den Log-Eintrag findet.
 */
export const errorHandler: ErrorRequestHandler = (err: unknown, _req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  const requestId = res.locals.requestId;
  const log = res.locals.log;

  if (err instanceof AppError) {
    log.warn(
      { event: 'app.error.handled', code: err.code, status: err.status, details: err.details },
      err.message,
    );
    res.status(err.status).json({
      error: { code: err.code, message: err.publicMessage, details: err.details, requestId },
    });
    return;
  }

  const clientError = asClientError(err);
  if (clientError) {
    const { status } = clientError;
    const { code, message } = clientErrorResponse(status);
    log.warn(
      {
        event: 'app.error.handled',
        code,
        status,
        // nur der feste Typ (z. B. 'entity.parse.failed') bzw. der Fehlername, keine Meldung
        parserType: typeof clientError.type === 'string' ? clientError.type : undefined,
        errName: err instanceof Error ? err.name : undefined,
      },
      'client error rejected',
    );
    res.status(status).json({ error: { code, message, requestId } });
    return;
  }

  log.error({ event: 'app.error.unhandled', err }, 'unhandled error');
  res.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message: 'Interner Fehler. Bitte später erneut versuchen.',
      requestId,
    },
  });
};
