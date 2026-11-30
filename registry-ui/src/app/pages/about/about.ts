import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { PUBLICATIONS } from './publications';

@Component({
  selector: 'app-about',
  imports: [RouterLink],
  templateUrl: './about.html',
})
export class About {
  protected readonly publications = PUBLICATIONS;
}
