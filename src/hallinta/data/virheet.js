// src/hallinta/data/virheet.js

/** Tallennus vanhalla versiolla: joku muu ehti muuttaa. `nykyinen` on tietokannan tämänhetkinen rivi. */
export class RistiriitaVirhe extends Error {
  constructor(viesti, nykyinen) {
    super(viesti);
    this.name = 'RistiriitaVirhe';
    this.nykyinen = nykyinen;
  }
}

export class OikeusVirhe extends Error {
  constructor(viesti) {
    super(viesti);
    this.name = 'OikeusVirhe';
  }
}

/** Verkko ei vastannut: tallennus jää jonoon ja lähetetään uudelleen. */
export class VerkkoVirhe extends Error {
  constructor(viesti) {
    super(viesti);
    this.name = 'VerkkoVirhe';
  }
}
