import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DOME_SECTIONS } from '../../core/dome/fields';
import { InfoTip } from '../../shared/info-tip';
import { PUBLICATIONS } from './publications';

@Component({
  selector: 'app-about',
  imports: [InfoTip, RouterLink],
  templateUrl: './about.html',
})
export class About {
  protected readonly publications = PUBLICATIONS;
  protected readonly parts = DOME_SECTIONS;
}
