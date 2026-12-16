import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { IMeetingPdfGeneratorPort } from '../../domain/ports/meeting-pdf-generator.port';
import { PdfGeneratorService } from '../../../../shared/utils/pdf-generator.service';
import { meetingPdfUrl } from '../../../../shared/utils/meeting-pdf-url.helper';
import { ConvocatoriaItemTipo } from '../../../../shared/enums/agenda-section.enum';
import { TipoHitoSeguimiento } from '../../../follow-up/domain/agenda-entregable.enums';
import { ConvocatoriaOrmEntity } from '../database/entities/convocatoria.orm-entity';
import { ConvocatoriaProtocoloOrmEntity } from '../database/entities/convocatoria-protocolo.orm-entity';
import {
  findInformeHitos,
  InformeHito,
} from '../repositories/meeting-typeorm.repository';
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
    const informeItems = agendaItems.filter(
      (item) =>
        item.itemTipo === ConvocatoriaItemTipo.INFORME_SEGUIMIENTO &&
        item.informeEntregadoId != null,
    );
    const hitos = await findInformeHitos(
      this.dataSource,
      informeItems.map((item) => item.informeEntregadoId as number),
    );
    const followUpReports = informeItems.map((item) => ({
      ceishCode: item.protocolo?.ceishCode || `PROT-${item.protocoloId}`,
      title: item.protocolo?.title || 'Sin título',
      investigatorName:
        item.protocolo?.principalInvestigator?.fullName ??
        'Investigador Principal',
      informeLabel: informeLabel(hitos.get(item.informeEntregadoId as number)),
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

/**
 * Rótulo del informe en la Sección III; los nombres son los de catalogos.tipos_documento
 * (migración 2000000000009, elegidos por la usuaria). Solo el avance lleva número.
 */
function informeLabel(hito: InformeHito | undefined): string {
  switch (hito?.tipoHito) {
    case TipoHitoSeguimiento.INFORME_INICIO:
      return 'Informe de inicio de actividades';
    case TipoHitoSeguimiento.INFORME_AVANCE:
      return `Informe periódico de avance n.º ${hito.numeroSecuencia}`;
    case TipoHitoSeguimiento.INFORME_FINAL:
      return 'Informe final';
    default:
      return 'Informe de seguimiento';
  }
}
