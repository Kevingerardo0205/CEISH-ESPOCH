import {
  INACTIVIDAD_SESION_MINUTOS,
  INTERVALO_REGISTRO_ACTIVIDAD_SEGUNDOS,
  MAX_INTENTOS_CODIGO,
  PLAZO_INFORME_FINAL_DIAS,
  PLAZO_INFORME_INICIO_DIAS,
  PLAZO_RESOLUCION_FIRMADA_HORAS,
  VIGENCIA_CODIGO_CONFIRMACION_MINUTOS,
  VIGENCIA_CODIGO_INVITACION_MINUTOS,
  VIGENCIA_CODIGO_RECUPERACION_MINUTOS,
} from './deadline-rules';

/** TSK-015-N15 — RF-17.3 (spec-003 v1.6.5): plazo de 96 horas corridas para subir la carta firmada. */
describe('TSK-015-N15 — PLAZO_RESOLUCION_FIRMADA_HORAS', () => {
  it('vale 96 horas corridas', () => {
    expect(PLAZO_RESOLUCION_FIRMADA_HORAS).toBe(96);
  });
});

/** TSK-016-SG03 — RF-15.1 (spec-003 v1.7.30): plazos de la agenda de seguimiento, en días calendario. */
describe('TSK-016-SG03 — plazos de la agenda de seguimiento', () => {
  it('el informe de inicio vence 30 días después de la aprobación', () => {
    expect(PLAZO_INFORME_INICIO_DIAS).toBe(30);
  });

  it('el informe final vence 60 días después del vencimiento de la aprobación', () => {
    expect(PLAZO_INFORME_FINAL_DIAS).toBe(60);
  });
});

/** TSK-SEC-03 — HU-001 n) (spec-001 v3.7.11): códigos de 6 dígitos. */
describe('TSK-SEC-03 — vigencias e intentos de los códigos', () => {
  it('confirmación 15 minutos, invitación 72 horas, recuperación 2 horas y 5 intentos', () => {
    expect(VIGENCIA_CODIGO_CONFIRMACION_MINUTOS).toBe(15);
    expect(VIGENCIA_CODIGO_INVITACION_MINUTOS).toBe(72 * 60);
    expect(VIGENCIA_CODIGO_RECUPERACION_MINUTOS).toBe(2 * 60);
    expect(MAX_INTENTOS_CODIGO).toBe(5);
  });
});

/** TSK-SEC-04 — HU-001 p) (spec-001 v3.7.12): cierre de sesión por inactividad. */
describe('TSK-SEC-04 — inactividad de la sesión', () => {
  it('1 hora sin actividad, y como máximo una escritura por minuto', () => {
    expect(INACTIVIDAD_SESION_MINUTOS).toBe(60);
    expect(INTERVALO_REGISTRO_ACTIVIDAD_SEGUNDOS).toBe(60);
  });
});
