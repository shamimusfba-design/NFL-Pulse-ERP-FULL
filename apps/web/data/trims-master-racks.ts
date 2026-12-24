export interface MasterRackDefinition {
  rack_id: string;
  buyer: string;
  shelves: Record<string, string[]>;
}

/** The store's Master Tracking Board, read from its photo of 2026-11-16. 'Not clear' marks a cell that could not be read. */
export const masterRackData: MasterRackDefinition[] = [
  {
    rack_id: "RACK-01A",
    buyer: "MAURICES",
    shelves: {
      "01": ["Sewing Thread"],
      "02": ["Main Label", "Care Label", "Ecom Sticker", "Hang Tag"],
      "03": ["Size Label", "Ending Sticker", "Hang Tag", "U Sticker", "Mobilon Tape"],
      "04": ["Sewing Thread"],
      "05": ["Sewing Thread"],
      "06": ["Elastic"],
      "07": ["Sewing Thread"],
      "08": ["Gum Tape", "Elastic Thread"],
      "09": ["Gum Tape", "Tag Pin", "Adhesive Sticker"],
      "10": ["Sewing Thread"],
      "11": ["Sewing Thread"],
      "12": ["Sewing Thread"],
      "13": ["Sewing Thread"],
      "14": ["Sewing Thread"],
      "15": ["Elastic"],
      "16": ["Sewing Thread"],
      "17": ["Sewing Thread"],
      "18": ["Sewing Thread"]
    }
  },
  {
    rack_id: "RACK-01B",
    buyer: "New Look",
    shelves: {
      "01": ["Sewing Thread"],
      "02": ["Care Label", "Main Label", "Size Label", "H. Sticker", "Carton Sticker"],
      "03": ["Tag Pin", "Lace"],
      "04": ["Elastic"],
      "05": ["Gum Tape"],
      "06": ["Elastic"],
      "07": ["Sewing Thread", "Elastic"],
      "08": ["Price Sticker", "Carton Sticker", "Size Sticker"],
      "09": ["Elastic"],
      "10": ["Elastic"],
      "11": ["RFID Label", "Hang Tag", "Sewing Thread"],
      "12": ["Elastic"],
      "13": ["Elastic"],
      "14": ["Gum Tape"],
      "15": ["Elastic"],
      "16": ["Elastic"],
      "17": ["Sewing Thread"],
      "18": ["Elastic"]
    }
  },
  {
    rack_id: "RACK-02A",
    buyer: "BS-ONLY",
    shelves: {
      "01": ["Sewing Thread"],
      "02": ["Hang Tag"],
      "03": ["Hang Tag"],
      "04": ["Sewing Thread"],
      "05": ["Hang Tag"],
      "06": ["Hang Tag"],
      "07": ["Sewing Thread"],
      "08": ["Hang Tag"],
      "09": ["Hang Tag"],
      "10": ["Sewing Thread"],
      "11": ["Hang Tag"],
      "12": ["Poly Bag"],
      "13": ["Sewing Thread"],
      "14": ["Hang Tag"],
      "15": ["Poly Bag"],
      "16": ["Sewing Thread"],
      "17": ["Hang Tag"],
      "18": ["Poly Bag"]
    }
  },
  {
    rack_id: "RACK-02B",
    buyer: "Asos / Miss Selfridge",
    shelves: {
      "01": ["Sewing Thread"],
      "02": ["Gum Tape"],
      "03": ["Poly Bag", "Elastic", "Sewing Thread"],
      "04": ["Sewing Thread"],
      "05": ["Sewing Thread"],
      "06": ["Elastic"],
      "07": ["Security Tag"],
      "08": ["Elastic"],
      "09": ["Tissue"],
      "10": ["Main Label", "Tag Pin", "File", "Sample"],
      "11": ["Main Label", "Size Label", "Tag Pin", "Hang Tag", "Odd Sticker"],
      "12": ["Poly Bag", "Hang Tag", "Button", "Lace"],
      "13": ["Not clear"],
      "14": ["Hang Tag", "Care Label", "Barcode Sticker", "Sample Carton"],
      "15": ["Poly Bag", "Sample Carton"],
      "16": ["Security Tag", "Kata"],
      "17": ["Hang Tag", "Sample", "Old File"],
      "18": ["Not clear"]
    }
  },
  {
    rack_id: "RACK-03A",
    buyer: "BS-ONLY",
    shelves: {
      "01": ["Sewing Thread"],
      "02": ["Hang Tag"],
      "03": ["Poly Bag"],
      "04": ["Sewing Thread"],
      "05": ["Hang Tag"],
      "06": ["Price Sticker"],
      "07": ["Sewing Thread"],
      "08": ["Hang Tag"],
      "09": ["Care Label"],
      "10": ["Sewing Thread"],
      "11": ["Hang Tag"],
      "12": ["Poly Bag"],
      "13": ["Sewing Thread"],
      "14": ["Hang Tag"],
      "15": ["Poly Bag"],
      "16": ["Sewing Thread"],
      "17": ["Hang Tag"],
      "18": ["Poly Bag"]
    }
  },
  {
    rack_id: "RACK-03B",
    buyer: "BS-ONLY",
    shelves: {
      "01": ["Sewing Thread"],
      "02": ["Zipper"],
      "03": ["Elastic"],
      "04": ["Sewing Thread"],
      "05": ["H-Bone Tape"],
      "06": ["Drawstring"],
      "07": ["Sewing Thread"],
      "08": ["Braided Tape"],
      "09": ["Twist Tape"],
      "10": ["Sewing Thread"],
      "11": ["Velvet Tape"],
      "12": ["Elastic", "H-Bone Tape"],
      "13": ["Sewing Thread"],
      "14": ["H-Bone Tape"],
      "15": ["Lurex Tape"],
      "16": ["Sewing Thread"],
      "17": ["Not clear"],
      "18": ["Not clear"]
    }
  },
  {
    rack_id: "RACK-04A",
    buyer: "BS-ONLY",
    shelves: {
      "01": ["Main Label", "Size Label"],
      "02": ["Main Label", "Size Label"],
      "03": ["Price Sticker"],
      "04": ["Main Label", "Size Label"],
      "05": ["Main Label", "Size Label"],
      "06": ["Price Sticker"],
      "07": ["Main Label", "Size Label"],
      "08": ["Button"],
      "09": ["Price Sticker"],
      "10": ["Main Label", "Size Label"],
      "11": ["Care Label"],
      "12": ["Care Label"],
      "13": ["Main Label", "Size Label"],
      "14": ["Care Label"],
      "15": ["Care Label"],
      "16": ["Main Label", "Size Label"],
      "17": ["Not clear"],
      "18": ["Care Label"]
    }
  },
  {
    rack_id: "RACK-04B",
    buyer: "BS-ONLY",
    shelves: {
      "01": ["Sewing Thread"],
      "02": ["Sewing Thread"],
      "03": ["Elastic"],
      "04": ["Sewing Thread"],
      "05": ["Sewing Thread"],
      "06": ["Elastic"],
      "07": ["Sewing Thread"],
      "08": ["Sewing Thread"],
      "09": ["Elastic"],
      "10": ["Sewing Thread"],
      "11": ["Sewing Thread"],
      "12": ["Poly Bag"],
      "13": ["Sewing Thread"],
      "14": ["Sewing Thread"],
      "15": ["Poly Bag"],
      "16": ["Sewing Thread"],
      "17": ["Sewing Thread"],
      "18": ["Poly Bag"]
    }
  },
  {
    rack_id: "RACK-05A",
    buyer: "BS-Name It",
    shelves: {
      "01": ["Sewing Thread"],
      "02": ["Main Label", "Size Label"],
      "03": ["Price Sticker"],
      "04": ["Sewing Thread"],
      "05": ["Badge Label", "Snap Button", "Price Sticker"],
      "06": ["Care Label"],
      "07": ["Sewing Thread"],
      "08": ["Snap Button"],
      "09": ["Care Label"],
      "10": ["Sewing Thread"],
      "11": ["Main Label", "Size Label"],
      "12": ["Care Label"],
      "13": ["Sewing Thread"],
      "14": ["Plastic Button"],
      "15": ["Care Label"],
      "16": ["Sewing Thread"],
      "17": ["Snap Button"],
      "18": ["Care Label"]
    }
  },
  {
    rack_id: "RACK-05B",
    buyer: "BS-ONLY",
    shelves: {
      "01": ["Sewing Thread"],
      "02": ["Sewing Thread"],
      "03": ["Not clear"],
      "04": ["Sewing Thread"],
      "05": ["Sewing Thread"],
      "06": ["Hanger Loop", "Sample Tag"],
      "07": ["Sewing Thread"],
      "08": ["Elastic"],
      "09": ["Elastic"],
      "10": ["Sewing Thread"],
      "11": ["Elastic"],
      "12": ["Elastic"],
      "13": ["Sewing Thread"],
      "14": ["Elastic"],
      "15": ["Elastic"],
      "16": ["Sewing Thread"],
      "17": ["Elastic"],
      "18": ["Elastic"]
    }
  },
  {
    rack_id: "RACK-06A",
    buyer: "BS-Name It",
    shelves: {
      "01": ["Sewing Thread"],
      "02": ["Hang Tag", "String"],
      "03": ["Hang Tag"],
      "04": ["Sewing Thread"],
      "05": ["Hang Tag", "String"],
      "06": ["Hang Tag"],
      "07": ["Nil"],
      "08": ["Nil"],
      "09": ["Nil"],
      "10": ["Sewing Thread"],
      "11": ["Main Label", "Size Label"],
      "12": ["String"],
      "13": ["Sewing Thread"],
      "14": ["Hang Tag", "String"],
      "15": ["Price Sticker"],
      "16": ["Nil"],
      "17": ["Nil"],
      "18": ["Nil"]
    }
  },
  {
    rack_id: "RACK-06B",
    buyer: "BS-Name It",
    shelves: {
      "01": ["Sewing Thread"],
      "02": ["Elastic"],
      "03": ["Elastic"],
      "04": ["Nil"],
      "05": ["Nil"],
      "06": ["Nil"],
      "07": ["Sewing Thread"],
      "08": ["Elastic"],
      "09": ["Elastic"],
      "10": ["Sewing Thread"],
      "11": ["Elastic"],
      "12": ["Elastic"],
      "13": ["Nil"],
      "14": ["Nil"],
      "15": ["Nil"],
      "16": ["Sewing Thread"],
      "17": ["Elastic"],
      "18": ["Elastic"]
    }
  },
  {
    rack_id: "RACK-07A",
    buyer: "BS-Name It",
    shelves: {
      "01": ["Sewing Thread"],
      "02": ["Sewing Thread", "Hang Tag"],
      "03": ["Poly Bag", "Hang Tag", "Price Ticket"],
      "04": ["Sewing Thread"],
      "05": ["Sewing Thread"],
      "06": ["Poly Bag"],
      "07": ["Sewing Thread"],
      "08": ["Sewing Thread"],
      "09": ["Poly Bag"],
      "10": ["Sewing Thread"],
      "11": ["Hang Tag", "Label"],
      "12": ["Poly Bag", "Hang Tag", "Mobilon Tape"],
      "13": ["Sewing Thread"],
      "14": ["Sewing Thread"],
      "15": ["Poly Bag"],
      "16": ["Sewing Thread"],
      "17": ["Sewing Thread"],
      "18": ["Poly Bag"]
    }
  },
  {
    rack_id: "RACK-07B",
    buyer: "BS-Name It",
    shelves: {
      "01": ["Sewing Thread"],
      "02": ["Elastic"],
      "03": ["Elastic"],
      "04": ["Sewing Thread"],
      "05": ["Elastic"],
      "06": ["Elastic"],
      "07": ["Sewing Thread"],
      "08": ["Elastic"],
      "09": ["Elastic"],
      "10": ["Sewing Thread"],
      "11": ["Elastic"],
      "12": ["Elastic"],
      "13": ["Sewing Thread"],
      "14": ["Elastic"],
      "15": ["Elastic"],
      "16": ["Sewing Thread"],
      "17": ["Elastic"],
      "18": ["Elastic"]
    }
  },
  {
    rack_id: "RACK-08A",
    buyer: "BS-Only & Sons",
    shelves: {
      "01": ["Sewing Thread"],
      "02": ["Sewing Thread", "Label"],
      "03": ["Poly Bag", "Label"],
      "04": ["Sewing Thread"],
      "05": ["Sewing Thread"],
      "06": ["Poly Bag", "Hang Tag", "String"],
      "07": ["Sewing Thread"],
      "08": ["Sewing Thread"],
      "09": ["Poly Bag"],
      "10": ["Sewing Thread"],
      "11": ["Size Label", "Button", "Care Label"],
      "12": ["Poly Bag", "Price Sticker"],
      "13": ["Sewing Thread"],
      "14": ["Sewing Thread", "Care Label"],
      "15": ["Price Sticker", "Poly Bag"],
      "16": ["Sewing Thread"],
      "17": ["Sewing Thread"],
      "18": ["Not clear"]
    }
  },
  {
    rack_id: "RACK-08B",
    buyer: "BS-Only & Sons",
    shelves: {
      "01": ["Sewing Thread"],
      "02": ["Hang Tag"],
      "03": ["Hang Tag", "Elastic"],
      "04": ["Sewing Thread"],
      "05": ["Hang Tag"],
      "06": ["Elastic"],
      "07": ["Sewing Thread"],
      "08": ["Hang Tag", "Elastic"],
      "09": ["Elastic"],
      "10": ["Sewing Thread"],
      "11": ["Hang Tag", "String"],
      "12": ["Elastic"],
      "13": ["Sewing Thread"],
      "14": ["Hang Tag", "Wash Tag", "String"],
      "15": ["Elastic"],
      "16": ["Sewing Thread"],
      "17": ["Sewing Thread"],
      "18": ["Elastic"]
    }
  },
  {
    rack_id: "RACK-09A",
    buyer: "BS-ONLY",
    shelves: {
      "01": ["Sewing Thread"],
      "02": ["Pearl", "Hang Tag"],
      "03": ["Lace"],
      "04": ["Sewing Thread"],
      "05": ["Lurex Drawstring", "Lace"],
      "06": ["Lace"],
      "07": ["Sewing Thread"],
      "08": ["White Paper"],
      "09": ["Lace"],
      "10": ["Sewing Thread"],
      "11": ["Label", "Sewing Thread", "Elastic"],
      "12": ["Tissue", "Lace", "Label", "Poly Bag"],
      "13": ["Sewing Thread"],
      "14": ["Lurex Drawstring"],
      "15": ["Sewing Thread", "Poly Bag"],
      "16": ["Sewing Thread"],
      "17": ["Tissue"],
      "18": ["Elastic"]
    }
  },
  {
    rack_id: "RACK-09B",
    buyer: "BS-Name It",
    shelves: {
      "01": ["Sewing Thread"],
      "02": ["Sewing Thread"],
      "03": ["Hang Tag"],
      "04": ["Sewing Thread"],
      "05": ["Sewing Thread"],
      "06": ["Elastic", "Badge Label"],
      "07": ["Sewing Thread"],
      "08": ["Sewing Thread"],
      "09": ["Elastic"],
      "10": ["Sewing Thread"],
      "11": ["Sewing Thread"],
      "12": ["Hang Tag", "String"],
      "13": ["Sewing Thread"],
      "14": ["Sewing Thread"],
      "15": ["Elastic"],
      "16": ["Sewing Thread"],
      "17": ["Sewing Thread"],
      "18": ["Sewing Thread"]
    }
  },
  {
    rack_id: "RACK-10A",
    buyer: "BS-ONLY",
    shelves: {
      "01": ["Sewing Thread"],
      "02": ["Hang Tag"],
      "03": ["Elastic"],
      "04": ["Sewing Thread"],
      "05": ["Hang Tag"],
      "06": ["Elastic"],
      "07": ["Sewing Thread"],
      "08": ["Hang Tag"],
      "09": ["Elastic"],
      "10": ["Sewing Thread"],
      "11": ["Hang Tag"],
      "12": ["Hang Tag"],
      "13": ["Sewing Thread"],
      "14": ["Hang Tag"],
      "15": ["Hang Tag"],
      "16": ["Sewing Thread"],
      "17": ["Hang Tag"],
      "18": ["Hang Tag"]
    }
  },
  {
    rack_id: "RACK-10B",
    buyer: "BS-ONLY",
    shelves: {
      "01": ["Sewing Thread"],
      "02": ["Sewing Thread"],
      "03": ["Old File"],
      "04": ["Sewing Thread"],
      "05": ["Button", "Lace"],
      "06": ["Old File"],
      "07": ["Sewing Thread"],
      "08": ["Lace"],
      "09": ["Elastic"],
      "10": ["Sewing Thread"],
      "11": ["Sewing Thread"],
      "12": ["Lace"],
      "13": ["Sewing Thread"],
      "14": ["Bow", "Button", "Metal Chain", "Stopper", "Eyelet"],
      "15": ["Zipper", "Seal Tag", "Hanger"],
      "16": ["Sewing Thread"],
      "17": ["Sewing Thread"],
      "18": ["Hang Tag"]
    }
  },
  {
    rack_id: "RACK-11A",
    buyer: "OVS SPA",
    shelves: {
      "01": ["HTL Label", "RFID Label"],
      "02": ["Back Board", "Zipper", "Poly Bag"],
      "03": ["Back Board", "Drawstring", "Lace", "String"],
      "04": ["String"],
      "05": ["Elastic"],
      "06": ["Zipper", "Lace", "Elastic"],
      "07": ["Nil"],
      "08": ["Nil"],
      "09": ["Nil"],
      "10": ["Hang Tag", "String", "Sewing Thread"],
      "11": ["Back Board", "Hanger Loop", "String", "Poly Bag"],
      "12": ["Drawstring", "Elastic"],
      "13": ["Sewing Thread"],
      "14": ["Sewing Thread"],
      "15": ["Elastic", "Drawstring"],
      "16": ["Nil"],
      "17": ["Nil"],
      "18": ["Nil"]
    }
  },
  {
    rack_id: "RACK-11B",
    buyer: "OVS SPA",
    shelves: {
      "01": ["Sewing Thread"],
      "02": ["Elastic"],
      "03": ["Elastic"],
      "04": ["Lurex Thread"],
      "05": ["Elastic", "Sewing Thread"],
      "06": ["Carton Sticker", "Zipper"],
      "07": ["Drawstring", "A4 Paper"],
      "08": ["Sewing Thread"],
      "09": ["Elastic"],
      "10": ["Elastic"],
      "11": ["Lurex Thread"],
      "12": ["Elastic", "Sewing Thread"],
      "13": ["Elastic", "Carton Sticker", "Sewing Thread"],
      "14": ["Adhesive Paper", "A4 Paper"],
      "15": ["Nil"],
      "16": ["Nil"],
      "17": ["Nil"],
      "18": ["Nil"]
    }
  },
  {
    rack_id: "RACK-12A",
    buyer: "OVS SPA",
    shelves: {
      "01": ["Care Label", "Main Label", "Size Label", "Sewing Thread"],
      "02": ["Button", "Importer Label", "Hang Tag", "Label"],
      "03": ["Hang Tag", "Elastic"],
      "04": ["Sewing Thread"],
      "05": ["Elastic"],
      "06": ["Elastic"],
      "07": ["Sewing Thread"],
      "08": ["Sewing Thread", "Main Label", "Size Label"],
      "09": ["Lace"],
      "10": ["Main Label", "Size Label", "Sewing Thread"],
      "11": ["Hang Tag", "Sewing Thread"],
      "12": ["Hang Tag", "Sewing Thread"],
      "13": ["Sewing Thread"],
      "14": ["Sewing Thread"],
      "15": ["Sewing Thread", "Drawstring"],
      "16": ["Sewing Thread"],
      "17": ["Lace"],
      "18": ["Not clear"]
    }
  },
  {
    rack_id: "RACK-12B",
    buyer: "OVS SPA",
    shelves: {
      "01": ["Sewing Thread"],
      "02": ["Elastic"],
      "03": ["Elastic", "Drawstring"],
      "04": ["Sewing Thread"],
      "05": ["Elastic"],
      "06": ["Elastic"],
      "07": ["Sewing Thread"],
      "08": ["Elastic"],
      "09": ["Elastic"],
      "10": ["Sewing Thread"],
      "11": ["Elastic"],
      "12": ["Elastic", "Drawstring"],
      "13": ["Elastic"],
      "14": ["Elastic"],
      "15": ["Elastic"],
      "16": ["Sewing Thread"],
      "17": ["Elastic", "Drawstring"],
      "18": ["Not clear"]
    }
  },
  {
    rack_id: "RACK-13A",
    buyer: "UTG",
    shelves: {
      "01": ["Sewing Thread"],
      "02": ["Sewing Thread", "Button", "Adhesive Sticker"],
      "03": ["Sewing Thread", "Mobilon Tape"],
      "04": ["Sewing Thread"],
      "05": ["Button", "Ribbon"],
      "06": ["Elastic", "Lace"],
      "07": ["Sewing Thread"],
      "08": ["Lace"],
      "09": ["Lace"],
      "10": ["Sewing Thread"],
      "11": ["Main Label"],
      "12": ["Hang Tag"],
      "13": ["Sewing Thread"],
      "14": ["Not clear"],
      "15": ["Elastic"],
      "16": ["Sewing Thread"],
      "17": ["Price Sticker"],
      "18": ["Tissue"]
    }
  },
  {
    rack_id: "RACK-13B",
    buyer: "OVS SPA",
    shelves: {
      "01": ["Care Label"],
      "02": ["Main Label"],
      "03": ["Elastic", "Rubber"],
      "04": ["RFID Label"],
      "05": ["Main Label"],
      "06": ["Proper Tape", "Elastic", "Hanger Loop"],
      "07": ["Sewing Thread"],
      "08": ["RFID Label"],
      "09": ["Old File"],
      "10": ["Sewing Thread"],
      "11": ["Main Label"],
      "12": ["Elastic", "Plastic Clip"],
      "13": ["Sewing Thread"],
      "14": ["Not clear"],
      "15": ["Not clear"],
      "16": ["Sewing Thread"],
      "17": ["Not clear"],
      "18": ["Not clear"]
    }
  },
  {
    rack_id: "RACK-14A",
    buyer: "UTG",
    shelves: {
      "01": ["Sewing Thread"],
      "02": ["Main Label"],
      "03": ["Hang Tag", "Elastic"],
      "04": ["Sewing Thread"],
      "05": ["Care Label"],
      "06": ["Elastic"],
      "07": ["Sewing Thread"],
      "08": ["Elastic"],
      "09": ["Elastic"],
      "10": ["Sewing Thread"],
      "11": ["Nil"],
      "12": ["Elastic"],
      "13": ["Sewing Thread"],
      "14": ["Not clear"],
      "15": ["Not clear"],
      "16": ["Sewing Thread"],
      "17": ["Elastic"],
      "18": ["Not clear"]
    }
  },
  {
    rack_id: "RACK-14B",
    buyer: "UTG",
    shelves: {
      "01": ["Sewing Thread"],
      "02": ["Elastic"],
      "03": ["Elastic"],
      "04": ["Sewing Thread"],
      "05": ["Elastic"],
      "06": ["Elastic"],
      "07": ["Sewing Thread"],
      "08": ["Poly Bag"],
      "09": ["Poly Bag"],
      "10": ["Sewing Thread"],
      "11": ["Elastic"],
      "12": ["Elastic"],
      "13": ["Sewing Thread"],
      "14": ["Not clear"],
      "15": ["Not clear"],
      "16": ["Sewing Thread"],
      "17": ["Poly Bag"],
      "18": ["Poly Bag"]
    }
  },
  {
    rack_id: "RACK-15A",
    buyer: "General",
    shelves: {
      "01": ["White Paper"],
      "02": ["White Paper"],
      "03": ["White Paper"],
      "04": ["Fabric"],
      "05": ["Fabric"],
      "06": ["Numbering Sticker"],
      "07": ["Numbering Sticker"],
      "08": ["Numbering Sticker"],
      "09": ["Numbering Sticker"],
      "10": ["Numbering Sticker"],
      "11": ["Numbering Sticker"],
      "12": ["Numbering Sticker"],
      "13": ["Numbering Sticker"],
      "14": ["Numbering Sticker"],
      "15": ["Numbering Sticker"],
      "16": ["Numbering Sticker"],
      "17": ["Numbering Sticker"],
      "18": ["Numbering Sticker"]
    }
  },
  {
    rack_id: "RACK-15B",
    buyer: "Gum Tape",
    shelves: {
      "01": ["Gum Tape"],
      "02": ["Gum Tape"],
      "03": ["Gum Tape"],
      "04": ["Gum Tape"],
      "05": ["Elastic"],
      "06": ["File"],
      "07": ["Sewing Thread"],
      "08": ["Gum Tape"],
      "09": ["Gum Tape"],
      "10": ["Gum Tape"],
      "11": ["Gum Tape"],
      "12": ["Gum Tape"],
      "13": ["Gum Tape"],
      "14": ["Not clear"],
      "15": ["Gum Tape"],
      "16": ["Sewing Thread"],
      "17": ["Gum Tape"],
      "18": ["Gum Tape"]
    }
  },
  {
    rack_id: "RACK-16A",
    buyer: "General",
    shelves: {
      "01": ["Light Shade"],
      "02": ["Light Shade"],
      "03": ["Inverter"],
      "04": ["Inverter"],
      "05": ["PVC Pipe"],
      "06": ["PVC Pipe"],
      "07": ["PVC Pipe"],
      "08": ["Bushing"],
      "09": ["Bushing"],
      "10": ["Bushing"],
      "11": ["Circuit Breaker"],
      "12": ["Angle"],
      "13": ["Angle"],
      "14": ["Angle"],
      "15": ["Angle"],
      "16": ["Angle"],
      "17": ["Ceiling Fan"],
      "18": ["Not clear"]
    }
  },
  {
    rack_id: "RACK-16B",
    buyer: "BS-Name It",
    shelves: {
      "01": ["Sewing Thread"],
      "02": ["Elastic"],
      "03": ["Elastic"],
      "04": ["Sewing Thread", "LCS Tag"],
      "05": ["Elastic"],
      "06": ["Elastic"],
      "07": ["Sewing Thread"],
      "08": ["Elastic"],
      "09": ["Elastic"],
      "10": ["Sewing Thread"],
      "11": ["Elastic"],
      "12": ["Elastic"],
      "13": ["Sewing Thread"],
      "14": ["Not clear"],
      "15": ["Elastic"],
      "16": ["Sewing Thread"],
      "17": ["Elastic"],
      "18": ["Elastic"]
    }
  },
  {
    rack_id: "RACK-17A",
    buyer: "General",
    shelves: {
      "01": ["Production File"],
      "02": ["Merchandising File"],
      "03": ["Personal File"],
      "04": ["Book"],
      "05": ["Book"],
      "06": ["Book"],
      "07": ["Book"],
      "08": ["Book"],
      "09": ["Book"],
      "10": ["Book"],
      "11": ["Magic Chalk"],
      "12": ["Arrow Sticker"],
      "13": ["Spot Lifter"],
      "14": ["Colour Shade Card"],
      "15": ["Accessories Trims Card"],
      "16": ["Recipe Book"],
      "17": ["Fabric Sticker"],
      "18": ["Not clear"]
    }
  },
  {
    rack_id: "RACK-17B",
    buyer: "BS-Name It",
    shelves: {
      "01": ["Sewing Thread"],
      "02": ["Drawstring"],
      "03": ["Tube Drawstring", "Elastic"],
      "04": ["Sewing Thread"],
      "05": ["H-Bone Tape"],
      "06": ["Tube Drawstring"],
      "07": ["Sewing Thread"],
      "08": ["Tube Drawstring", "Hanger Loop"],
      "09": ["Tube Drawstring"],
      "10": ["Sewing Thread"],
      "11": ["Drawstring"],
      "12": ["Tube Drawstring", "Elastic"],
      "13": ["Sewing Thread"],
      "14": ["H-Bone Tape", "Elastic"],
      "15": ["Tube Drawstring", "Lace"],
      "16": ["Sewing Thread", "LCS Tag"],
      "17": ["H-Bone Tape", "Tube Drawstring"],
      "18": ["Tube Drawstring"]
    }
  },
  {
    rack_id: "RACK-18A",
    buyer: "General",
    shelves: {
      "01": ["Air Pipe"],
      "02": ["PVC Pipe"],
      "03": ["Wheel 6\""],
      "04": ["Globe Valve"],
      "05": ["Pump"],
      "06": ["Gypsum Board"],
      "07": ["Exhaust Fan"],
      "08": ["Light Shade"],
      "09": ["Motor"],
      "10": ["Motor"],
      "11": ["Motor"],
      "12": ["Rubber Mat"],
      "13": ["Filter"],
      "14": ["Filter"],
      "15": ["Cargo Box"],
      "16": ["Ceiling Fan"],
      "17": ["Motor"],
      "18": ["Not clear"]
    }
  },
  {
    rack_id: "RACK-18B",
    buyer: "OVS SPA",
    shelves: {
      "01": ["Sewing Thread"],
      "02": ["Sewing Thread"],
      "03": ["Hang Tag"],
      "04": ["Sewing Thread"],
      "05": ["Sewing Thread"],
      "06": ["Hang Tag"],
      "07": ["Sewing Thread"],
      "08": ["Sewing Thread"],
      "09": ["Hang Tag"],
      "10": ["Sewing Thread"],
      "11": ["Sewing Thread"],
      "12": ["Hang Tag"],
      "13": ["Sewing Thread"],
      "14": ["Sewing Thread"],
      "15": ["Hang Tag"],
      "16": ["Sewing Thread"],
      "17": ["Sewing Thread"],
      "18": ["Hang Tag"]
    }
  },
  {
    rack_id: "RACK-19A",
    buyer: "General",
    shelves: {
      "01": ["Barcode Sticker"],
      "02": ["Barcode Sticker"],
      "03": ["Barcode Sticker"],
      "04": ["Barcode Ribbon"],
      "05": ["Iron Net"],
      "06": ["Iron Net"],
      "07": ["Flow Switch"],
      "08": ["Flow Switch"],
      "09": ["Amper Switch"],
      "10": ["Tyre"],
      "11": ["Tyre"],
      "12": ["Uniform"],
      "13": ["Uniform"],
      "14": ["Uniform"],
      "15": ["Light Shade"],
      "16": ["Water Heater"],
      "17": ["Elbow"],
      "18": ["Not clear"]
    }
  },
  {
    rack_id: "RACK-19B",
    buyer: "OVS SPA",
    shelves: {
      "01": ["Sewing Thread"],
      "02": ["Hang Tag"],
      "03": ["Poly Bag"],
      "04": ["Sewing Thread"],
      "05": ["Sewing Thread"],
      "06": ["Poly Bag"],
      "07": ["Sewing Thread"],
      "08": ["Sewing Thread"],
      "09": ["Poly Bag"],
      "10": ["Sewing Thread"],
      "11": ["Sewing Thread"],
      "12": ["Poly Bag"],
      "13": ["Sewing Thread"],
      "14": ["Sewing Thread"],
      "15": ["Poly Bag"],
      "16": ["Elastic", "Sewing Thread"],
      "17": ["Sewing Thread"],
      "18": ["Poly Bag"]
    }
  },
  {
    rack_id: "RACK-20A",
    buyer: "General",
    shelves: {
      "01": ["Electric Cable"],
      "02": ["Electric Cable"],
      "03": ["Electric Cable"],
      "04": ["Pinium"],
      "05": ["Pin Holder"],
      "06": ["Pin Bar"],
      "07": ["Gear Box"],
      "08": ["PRV Regulator"],
      "09": ["Motor"],
      "10": ["Motor"],
      "11": ["Gasket"],
      "12": ["Gasket"],
      "13": ["Gasket"],
      "14": ["Circuit Breaker"],
      "15": ["Circuit Breaker"],
      "16": ["Glass Wool"],
      "17": ["Glass Wool"],
      "18": ["Glass Wool"]
    }
  },
  {
    rack_id: "RACK-20B",
    buyer: "OVS SPA",
    shelves: {
      "01": ["Mesh Fabric"],
      "02": ["Elastic", "Eyelet", "Button"],
      "03": ["Button", "Eyelet"],
      "04": ["Elastic"],
      "05": ["Elastic", "Mesh"],
      "06": ["Elastic"],
      "07": ["Elastic", "Mesh"],
      "08": ["Elastic"],
      "09": ["Elastic"],
      "10": ["Eyelet"],
      "11": ["Elastic"],
      "12": ["Elastic", "Button"],
      "13": ["Elastic"],
      "14": ["Elastic", "Mesh"],
      "15": ["Elastic"],
      "16": ["Mesh", "Elastic"],
      "17": ["Elastic"],
      "18": ["Elastic"]
    }
  }
];

export const TOTAL_MASTER_RACKS = masterRackData.length;
export const TOTAL_MASTER_SHELVES = masterRackData.reduce(
  (sum, r) => sum + Object.keys(r.shelves).length,
  0
);

export function getMasterRackBuyerColor(buyer: string): string {
  const b = (buyer || '').toUpperCase();
  if (b.includes('ONLY & SONS') || b.includes('ONS')) return '#F59E0B';
  if (b.includes('ONLY')) return '#3B82F6';
  if (b.includes('OVS')) return '#8B5CF6';
  if (b.includes('NAME IT') || b.includes('NMT')) return '#EC4899';
  if (b.includes('UTG')) return '#10B981';
  if (b.includes('MAURICE')) return '#0EA5E9';
  if (b.includes('NEW LOOK')) return '#F43F5E';
  if (b.includes('ASOS') || b.includes('SELFRIDGE')) return '#14B8A6';
  if (b.includes('GUM TAPE')) return '#D97706';
  return '#64748B';
}

export function doesBuyerMatchRack(csvBuyer: string, rackBuyer: string): boolean {
  const cb = (csvBuyer || '').trim().toUpperCase();
  const rb = (rackBuyer || '').trim().toUpperCase();
  if (!cb || !rb) return false;
  if (rb === 'BS-ONLY & SONS') return cb.includes('ONLY & SONS') || cb.includes('ONS');
  if (rb === 'BS-ONLY') return cb.includes('ONLY') && !cb.includes('ONLY & SONS') && !cb.includes('ONS');
  if (rb === 'BS-NAME IT') return cb.includes('NAME IT') || cb.includes('NMT');
  if (rb === 'OVS SPA') return cb.includes('OVS');
  if (rb === 'UTG') return cb.includes('UTG');
  if (rb === 'MAURICES') return cb.includes('MAURICE');
  if (rb === 'NEW LOOK') return cb.includes('NEW LOOK');
  if (rb === 'ASOS / MISS SELFRIDGE') return cb.includes('ASOS') || cb.includes('SELFRIDGE');
  return cb === rb;
}

export function getRackSide(rackId: string): 'A' | 'B' {
  return rackId.toUpperCase().endsWith('B') ? 'B' : 'A';
}

export function getRackZone(rackId: string): string {
  const numMatch = rackId.match(/(\d+)/);
  const num = numMatch ? parseInt(numMatch[1], 10) : 1;
  const side = getRackSide(rackId);
  if (rackId === 'RACK-15B') return `Side B · Gum Tape Bay`;
  if (side === 'A' && num >= 15) return `Side A · General & Utility`;
  return `Side ${side} · Row ${String(num).padStart(2, '0')}`;
}

export function inferCategoryFromShelfItems(items: string[]): string {
  const joined = items.join(' ').toLowerCase();
  if (!joined || joined === 'nil') return 'OTHER';
  if (joined.includes('thread')) return 'THREAD';
  if (joined.includes('poly bag') || joined.includes('poly')) return 'POLY';
  if (joined.includes('hang tag') || joined.includes('price ticket') || joined.includes('price sticker') || joined.includes('sticker') || joined.includes('security tag') || joined.includes('string')) return 'HANGTAG';
  if (joined.includes('label')) return 'LABEL';
  if (joined.includes('elastic')) return 'ELASTIC';
  if (joined.includes('zipper')) return 'ZIPPER';
  if (joined.includes('button') || joined.includes('eyelet')) return 'BUTTON';
  if (joined.includes('drawstring') || joined.includes('tape') || joined.includes('lace')) return 'TAPE';
  if (joined.includes('tissue') || joined.includes('back board') || joined.includes('box') || joined.includes('clip')) return 'PACKAGING';
  return 'OTHER';
}
