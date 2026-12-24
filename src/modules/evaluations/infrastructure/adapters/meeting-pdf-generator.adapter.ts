import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { IMeetingPdfGeneratorPort } from '../../domain/ports/meeting-pdf-generator.port';
import { PdfGeneratorService } from '../../../../shared/utils/pdf-generator.service';
import { meetingPdfUrl } from '../../../../shared/utils/meeting-pdf-url.helper';
import { ConvocatoriaItemTipo } from '../../../../shared/enums/agenda-section.enum';
import { etiquetaInformeSeguimiento } from '../../../follow-up/domain/agenda-entregable.enums';
import { ETIQUETA_SOLICITUD_RENOVACION_AGENDA } from '../../../follow-up/domain/solicitud-renovacion.enums';
import { ConvocatoriaOrmEntity } from '../database/entities/convocatoria.orm-entity';
import { ConvocatoriaProtocoloOrmEntity } from '../database/entities/convocatoria-protocolo.orm-entity';
import { findInformeHitos } from '../repositories/meeting-typeorm.repository';
import * as fs from 'fs';
import * as path from 'path';

@Injectable()
export class MeetingPdfGeneratorAdapter implements IMeetingPdfGeneratorPort {
  constructor(
    private readonly dataSource: DataSource,
    private readonly pdfGeneratorService: PdfGeneratorService,
  ) {}

  async generateAgendaPdf(
    meetingId: string,
  ): Promise<{ url: string; buffer: Buffer }> {
    const convocatoriaRepo = this.dataSource.getRepository(
      ConvocatoriaOrmEntity,
    );
    const meeting = await convocatoriaRepo.findOne({
      where: { id: meetingId },
      relations: ['lugar'],
    });

    if (!meeting) {
      throw new NotFoundException(
        `Convocatoria con ID ${meetingId} no encontrada para generar Orden del Día en PDF.`,
      );
    }

    const itemsRepo = this.dataSource.getRepository(
      ConvocatoriaProtocoloOrmEntity,
    );
    const agendaItems = await itemsRepo.find({
      where: { convocatoriaId: meetingId },
      relations: ['protocolo', 'protocolo.principalInvestigator', 'version'],
      order: { orden: 'ASC' },
    });

    const evaluationProtocols = agendaItems
      .filter((item) => item.itemTipo === ConvocatoriaItemTipo.PROTOCOLO)
      .map((item) => ({
        ceishCode: item.protocolo?.ceishCode || `PROT-${item.protocoloId}`,
        title: item.protocolo?.title || 'Sin título',
        investigatorName:
          item.protocolo?.principalInvestigator?.fullName ??
          'Investigador Principal',
      }));

    // TSK-016-SG08e (decisión 62): Sección III con los ítems INFORME_SEGUIMIENTO.
    // TSK-016-SG14 (v1.7.56, decisión 133): también los SOLICITUD_RENOVACION, con su propio
    // rótulo, en el orden de la agenda.
    const esInforme = (item: ConvocatoriaProtocoloOrmEntity): boolean =>
      item.itemTipo === ConvocatoriaItemTipo.INFORME_SEGUIMIENTO &&
      item.informeEntregadoId != null;
    const seccionTresItems = agendaItems.filter(
      (item) =>
        esInforme(item) ||
        item.itemTipo === ConvocatoriaItemTipo.SOLICITUD_RENOVACION,
    );
    const hitos = await findInformeHitos(
      this.dataSource,
      seccionTresItems
        .filter(esInforme)
        .map((item) => item.informeEntregadoId as number),
    );
    const followUpReports = seccionTresItems.map((item) => ({
      ceishCode: item.protocolo?.ceishCode || `PROT-${item.protocoloId}`,
      title: item.protocolo?.title || 'Sin título',
      investigatorName:
        item.protocolo?.principalInvestigator?.fullName ??
        'Investigador Principal',
      informeLabel: esInforme(item)
        ? etiquetaInformeSeguimiento(
            hitos.get(item.informeEntregadoId as number)?.tipoHito,
            hitos.get(item.informeEntregadoId as number)?.numeroSecuencia,
          )
        : ETIQUETA_SOLICITUD_RENOVACION_AGENDA,
    }));

    const meetingTime = meeting.fechaReunion
      ? new Date(meeting.fechaReunion).toLocaleTimeString('es-ES', {
          hour: '2-digit',
          minute: '2-digit',
          timeZone: 'America/Guayaquil',
        })
      : 'Por definir';

    const placeName = meeting.lugar?.nombre ?? 'Por definir';

    const pdfBuffer = await this.pdfGeneratorService.generateCallPdf({
      code: meeting.numeroConvocatoria || '001-2026',
      // fechaReunion está tipado como Date en el ORM pero la BD admite NULL
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion
      date: meeting.fechaReunion as Date | null,
      time: meetingTime,
      placeName,
      sessionType: meeting.tipoSession,
      protocols: evaluationProtocols,
      informes: followUpReports,
    });

    const uploadDir = path.resolve(process.cwd(), 'uploads', 'convocatorias');
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }

    const fileName = `convocatoria-${meeting.numeroConvocatoria || meetingId}-orden-del-dia.pdf`;
    const filePath = path.join(uploadDir, fileName);
    fs.writeFileSync(filePath, pdfBuffer);

    const relativeUrl = meetingPdfUrl(meetingId);
    meeting.ordenDiaPdfPath = relativeUrl;
    await convocatoriaRepo.save(meeting);

    return { url: relativeUrl, buffer: pdfBuffer };
  }
}
