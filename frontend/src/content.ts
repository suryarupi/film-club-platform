// What the public "The Club" page shows. Edit this file, save it, and the page updates.
export interface ShortFilm { title: string; description?: string; url: string }

// Add one entry per short film. Any of these links work:
//   YouTube:   https://www.youtube.com/watch?v=XXXXXXXXXXX   or   https://youtu.be/XXXXXXXXXXX
//              (plays inside the page, and nothing from YouTube loads until someone presses play)
//   Instagram or any other site: the link to the post or reel (it opens in a new tab)
//   A video file you host yourself: https://example.com/film.mp4
//
// Example (remove the // at the start of the lines and put in your own details):
export const SHORT_FILMS: ShortFilm[] = [
  // { title: 'Our first short film', description: 'A five minute story about a lost umbrella.', url: 'https://www.youtube.com/watch?v=XXXXXXXXXXX' },
  // { title: 'Behind the scenes', url: 'https://www.instagram.com/reel/XXXXXXXXXXX/' },
];
