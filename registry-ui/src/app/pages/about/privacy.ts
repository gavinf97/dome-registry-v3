import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

/**
 * Follows the Observatory's privacy notice, with what the Registry does differently: accounts,
 * entries, alerts, Copilot and tokens. There are no analytics here. Change it with the features.
 */
@Component({
  selector: 'app-about-privacy',
  imports: [RouterLink],
  templateUrl: './privacy.html',
  styleUrl: './privacy.scss',
})
export class AboutPrivacy {}
