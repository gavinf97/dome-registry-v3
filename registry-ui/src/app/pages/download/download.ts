import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-download',
  imports: [RouterLink],
  templateUrl: './download.html',
  styles: '.formats { min-width: 40rem; }',
})
export class Download {}
