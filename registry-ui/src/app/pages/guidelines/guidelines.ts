import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { InfoTip } from '../../shared/info-tip';
import { DOME_SECTIONS } from '../../core/dome/fields';

/** The fields that dome-ml.org/guidelines labels as a requirement. The others are recommendations. */
const REQUIRED = new Set([
  'dataset/availability',
  'dataset/provenance',
  'dataset/redundancy',
  'dataset/splits',
  'optimization/algorithm',
  'optimization/meta',
  'optimization/regularization',
  'model/availability',
  'model/output',
  'evaluation/measure',
  'evaluation/method',
  'evaluation/comparison',
]);

@Component({
  selector: 'app-guidelines',
  imports: [InfoTip, RouterLink],
  templateUrl: './guidelines.html',
  styleUrl: './guidelines.scss',
})
export class Guidelines {
  protected readonly sections = DOME_SECTIONS.map((s) => ({
    ...s,
    fields: s.fields.map((f) => ({ ...f, level: REQUIRED.has(f.path) ? 'Requirement' : 'Recommendation' })),
  }));
}
