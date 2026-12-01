import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CopilotMark } from '../../shared/copilot-mark';

@Component({
  selector: 'app-about-support',
  imports: [CopilotMark, RouterLink],
  templateUrl: './support.html',
  styleUrl: './support.scss',
})
export class AboutSupport {}
