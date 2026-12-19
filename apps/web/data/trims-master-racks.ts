export interface MasterRackDefinition {
  rack_id: string;
  buyer: string;
  shelves: Record<string, string[]>;
}

export const masterRackData: MasterRackDefinition[] = [
  {
    rack_id: "RACK-01A",
    buyer: "MAURICES",
    shelves: {
      "01": ["Sewing Thread"],
      "02": ["Main Label", "Care Label", "Size Label", "Hang Tag"],
      "03": ["Size Label", "Heat Seal Label", "Back Neck Tape"],
      "04": ["Sewing Thread"],
      "05": ["Sewing Thread"],
      "06": ["Elastic"],
      "07": ["Sewing Thread"],
      "08": ["Gum Tape", "Elastic", "Thread"],
      "09": ["Elastic", "Back Neck Tape"],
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
      "02": ["Care Label", "Size Label", "Hang Tag"],
      "03": ["Tag Pin", "Lace"],
      "04": ["Elastic"],
      "05": ["Gum Tape"],
      "06": ["Elastic"],
      "07": ["Elastic", "Sewing Thread"],
      "08": ["Sticker", "Size Sticker", "Sewing Thread"],
      "09": ["Elastic"],
      "10": ["Elastic"],
      "11": ["Elastic", "Hang Tag", "Sewing Thread"],
      "12": ["Elastic", "Lace"],
      "13": ["Elastic"],
      "14": ["Button", "Sewing Thread"],
      "15": ["Elastic", "Sewing Thread"],
      "16": ["Elastic"],
      "17": ["Sewing Thread"],
      "18": ["Sewing Thread"]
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
      "07": ["Elastic"],
      "08": ["Hang Tag"],
      "09": ["Hang Tag"],
      "10": ["Hang Tag"],
      "11": ["Sewing Thread"],
      "12": ["Poly Bag"],
      "13": ["Sewing Thread"],
      "14": ["Poly Bag"],
      "15": ["Poly Bag"],
      "16": ["Sewing Thread"],
      "17": ["Hang Tag"],
      "18": ["Poly Bag"]
    }
  },
  {
    rack_id: "RACK-02B",
    buyer: "Mas / M&S",
    shelves: {
      "01": ["Sewing Thread"],
      "02": ["Gum Tape", "Glove"],
      "03": ["Elastic"],
      "04": ["Sewing Thread"],
      "05": ["Sewing Thread"],
      "06": ["Elastic"],
      "07": ["Security Tag"],
      "08": ["Elastic"],
      "09": ["Tissue"],
      "10": ["Main Label", "Tag Pin", "Sample"],
      "11": ["Main Label", "Care Label", "Hang Tag", "Size Label"],
      "12": ["Poly Bag", "Elastic"],
      "13": ["Lace"],
      "14": ["Poly Bag", "Sticker"],
      "15": ["Poly Bag", "Sticker"],
      "16": ["Security Tag"],
      "17": ["Sewing Thread"],
      "18": ["Old File"]
    }
  },
  {
    rack_id: "RACK-03A",
    buyer: "BS-ONLY",
    shelves: {
      "01": ["Sewing Thread"],
      "02": ["Hang Tag"],
      "03": ["Poly Bag"],
      "04": ["Hang Tag"],
      "05": ["Elastic"],
      "06": ["Elastic"],
      "07": ["Hang Tag"],
      "08": ["Hang Tag"],
      "09": ["Care Label"],
      "10": ["Hang Tag"],
      "11": ["Hang Tag"],
      "12": ["Poly Bag"],
      "13": ["Hang Tag"],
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
      "02": ["Hang Tag"],
      "03": ["Zipper"],
      "04": ["Drawstring"],
      "05": ["Drawstring"],
      "06": ["H-Tape"],
      "07": ["Elastic"],
      "08": ["Elastic"],
      "09": ["Elastic"],
      "10": ["Elastic"],
      "11": ["Elastic"],
      "12": ["Elastic"],
      "13": ["Elastic"],
      "14": ["Elastic"],
      "15": ["Elastic"],
      "16": ["Sewing Thread"],
      "17": ["Hang Tag"],
      "18": ["Poly Bag"]
    }
  },
  {
    rack_id: "RACK-04A",
    buyer: "BS-ONLY",
    shelves: {
      "01": ["Main Label", "Size Label"],
      "02": ["Main Label", "Size Label"],
      "03": ["Main Label", "Size Label"],
      "04": ["Main Label", "Size Label"],
      "05": ["Main Label", "Size Label"],
      "06": ["Main Label", "Size Label"],
      "07": ["Main Label", "Size Label"],
      "08": ["Button"],
      "09": ["Price Ticket"],
      "10": ["Care Label"],
      "11": ["Care Label"],
      "12": ["Care Label"],
      "13": ["Care Label"],
      "14": ["Care Label"],
      "15": ["Care Label"],
      "16": ["Sewing Thread"],
      "17": ["Sewing Thread"],
      "18": ["Sewing Thread"]
    }
  },
  {
    rack_id: "RACK-04B",
    buyer: "BS-ONLY",
    shelves: {
      "01": ["Sewing Thread"],
      "02": ["Sewing Thread"],
      "03": ["Sewing Thread"],
      "04": ["Sewing Thread"],
      "05": ["Sewing Thread"],
      "06": ["Sewing Thread"],
      "07": ["Sewing Thread"],
      "08": ["Sewing Thread"],
      "09": ["Sewing Thread"],
      "10": ["Sewing Thread"],
      "11": ["Sewing Thread"],
      "12": ["Sewing Thread"],
      "13": ["Sewing Thread"],
      "14": ["Sewing Thread"],
      "15": ["Sewing Thread"],
      "16": ["Sewing Thread"],
      "17": ["Sewing Thread"],
      "18": ["Sewing Thread"]
    }
  },
  {
    rack_id: "RACK-05A",
    buyer: "BS-Name It",
    shelves: {
      "01": ["Sewing Thread"],
      "02": ["Poly Bag", "Sticker"],
      "03": ["Sewing Thread"],
      "04": ["Sewing Thread"],
      "05": ["Hang Tag"],
      "06": ["Care Label"],
      "07": ["Sewing Thread"],
      "08": ["Snap Button"],
      "09": ["Care Label"],
      "10": ["Sewing Thread"],
      "11": ["Care Label"],
      "12": ["Care Label"],
      "13": ["Sewing Thread"],
      "14": ["Plastic Button"],
      "15": ["Care Label"],
      "16": ["Sewing Thread"],
      "17": ["Snap Button"],
      "18": ["Sewing Thread"]
    }
  },
  {
    rack_id: "RACK-05B",
    buyer: "BS-ONLY",
    shelves: {
      "01": ["Sewing Thread"],
      "02": ["Sewing Thread"],
      "03": ["Elastic"],
      "04": ["Sewing Thread"],
      "05": ["Elastic"],
      "06": ["Elastic"],
      "07": ["Elastic"],
      "08": ["Elastic"],
      "09": ["Elastic"],
      "10": ["Elastic"],
      "11": ["Elastic"],
      "12": ["Elastic"],
      "13": ["Elastic"],
      "14": ["Elastic"],
      "15": ["Elastic"],
      "16": ["Elastic"],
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
      "04": ["Hang Tag"],
      "05": ["Hang Tag"],
      "06": ["Hang Tag"],
      "07": ["Nil"],
      "08": ["Nil"],
      "09": ["Nil"],
      "10": ["Nil"],
      "11": ["Nil"],
      "12": ["Nil"],
      "13": ["Nil"],
      "14": ["Nil"],
      "15": ["Nil"],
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
      "04": ["Elastic"],
      "05": ["Elastic"],
      "06": ["Elastic"],
      "07": ["Sewing Thread"],
      "08": ["Sewing Thread"],
      "09": ["Sewing Thread"],
      "10": ["Sewing Thread"],
      "11": ["Sewing Thread"],
      "12": ["Sewing Thread"],
      "13": ["Sewing Thread"],
      "14": ["Sewing Thread"],
      "15": ["Sewing Thread"],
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
      "02": ["Poly Bag"],
      "03": ["Poly Bag"],
      "04": ["Sewing Thread"],
      "05": ["Poly Bag"],
      "06": ["Poly Bag"],
      "07": ["Sewing Thread"],
      "08": ["Sewing Thread"],
      "09": ["Poly Bag"],
      "10": ["Poly Bag"],
      "11": ["Hang Tag"],
      "12": ["Poly Bag"],
      "13": ["Sewing Thread"],
      "14": ["Poly Bag"],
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
      "04": ["Elastic"],
      "05": ["Elastic"],
      "06": ["Elastic"],
      "07": ["Elastic"],
      "08": ["Elastic"],
      "09": ["Elastic"],
      "10": ["Elastic"],
      "11": ["Elastic"],
      "12": ["Elastic"],
      "13": ["Elastic"],
      "14": ["Elastic"],
      "15": ["Elastic"],
      "16": ["Elastic"],
      "17": ["Elastic"],
      "18": ["Elastic"]
    }
  },
  {
    rack_id: "RACK-08A",
    buyer: "BS-Only & Sons",
    shelves: {
      "01": ["Sewing Thread"],
      "02": ["Poly Bag", "Size Label"],
      "03": ["Poly Bag"],
      "04": ["Sewing Thread"],
      "05": ["Sewing Thread"],
      "06": ["Hang Tag"],
      "07": ["Sewing Thread"],
      "08": ["Sewing Thread"],
      "09": ["Poly Bag"],
      "10": ["Poly Bag"],
      "11": ["Size Label", "Button", "Care Label"],
      "12": ["Poly Bag"],
      "13": ["Sewing Thread"],
      "14": ["Sewing Thread"],
      "15": ["Sewing Thread"],
      "16": ["Sewing Thread"],
      "17": ["Sewing Thread"],
      "18": ["Poly Bag"]
    }
  },
  {
    rack_id: "RACK-08B",
    buyer: "BS-Only & Sons",
    shelves: {
      "01": ["Sewing Thread"],
      "02": ["Hang Tag"],
      "03": ["Hang Tag"],
      "04": ["Sewing Thread"],
      "05": ["Sewing Thread"],
      "06": ["Sewing Thread"],
      "07": ["Sewing Thread"],
      "08": ["Hang Tag"],
      "09": ["Elastic"],
      "10": ["Elastic"],
      "11": ["Elastic"],
      "12": ["Elastic"],
      "13": ["Elastic"],
      "14": ["Elastic"],
      "15": ["Elastic"],
      "16": ["Elastic"],
      "17": ["Elastic"],
      "18": ["Elastic"]
    }
  },
  {
    rack_id: "RACK-09A",
    buyer: "BS-ONLY",
    shelves: {
      "01": ["Pearl"],
      "02": ["Hang Tag"],
      "03": ["Hang Tag"],
      "04": ["Sewing Thread"],
      "05": ["Lace"],
      "06": ["Lace"],
      "07": ["Sewing Thread"],
      "08": ["Sewing Thread"],
      "09": ["Lace"],
      "10": ["Elastic"],
      "11": ["Elastic"],
      "12": ["Elastic"],
      "13": ["Elastic"],
      "14": ["Elastic"],
      "15": ["Sewing Thread"],
      "16": ["Sewing Thread"],
      "17": ["Elastic"],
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
      "06": ["Elastic", "Eyelet"],
      "07": ["Sewing Thread"],
      "08": ["Hang Tag"],
      "09": ["Elastic"],
      "10": ["Elastic"],
      "11": ["Elastic"],
      "12": ["Elastic"],
      "13": ["Elastic"],
      "14": ["Elastic"],
      "15": ["Elastic"],
      "16": ["Elastic"],
      "17": ["Elastic"],
      "18": ["Elastic"]
    }
  },
  {
    rack_id: "RACK-10A",
    buyer: "BS-ONLY",
    shelves: {
      "01": ["Sewing Thread"],
      "02": ["Hang Tag"],
      "03": ["Sewing Thread"],
      "04": ["Sewing Thread"],
      "05": ["Sewing Thread"],
      "06": ["Sewing Thread"],
      "07": ["Hang Tag"],
      "08": ["Hang Tag"],
      "09": ["Elastic"],
      "10": ["Elastic"],
      "11": ["Hang Tag"],
      "12": ["Hang Tag"],
      "13": ["Sewing Thread"],
      "14": ["Sewing Thread"],
      "15": ["Sewing Thread"],
      "16": ["Hang Tag"],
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
      "03": ["Sewing Thread"],
      "04": ["Sewing Thread"],
      "05": ["Button", "Old File"],
      "06": ["Lace"],
      "07": ["Sewing Thread"],
      "08": ["Sewing Thread"],
      "09": ["Lace"],
      "10": ["Lace"],
      "11": ["Lace"],
      "12": ["Lace"],
      "13": ["Sewing Thread"],
      "14": ["Sewing Thread"],
      "15": ["Sewing Thread"],
      "16": ["Sewing Thread"],
      "17": ["Sewing Thread"],
      "18": ["Sewing Thread"]
    }
  },
  {
    rack_id: "RACK-11A",
    buyer: "OVS SPA",
    shelves: {
      "01": ["RFID Label", "HTL Label"],
      "02": ["Poly Bag", "Back Board", "Zipper"],
      "03": ["Lace", "Back Board", "String"],
      "04": ["Elastic"],
      "05": ["Elastic"],
      "06": ["Elastic", "Zipper"],
      "07": ["Nil"],
      "08": ["Nil"],
      "09": ["Nil"],
      "10": ["Hang Tag"],
      "11": ["Elastic"],
      "12": ["Drawstring"],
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
      "05": ["Sewing Thread"],
      "06": ["Elastic"],
      "07": ["Drawstring", "A4 Paper"],
      "08": ["Sewing Thread"],
      "09": ["Elastic"],
      "10": ["Elastic"],
      "11": ["Lurex Thread"],
      "12": ["Elastic", "Sewing Thread"],
      "13": ["Elastic"],
      "14": ["Elastic", "Adhesive Paper"],
      "15": ["Sewing Thread", "Elastic"],
      "16": ["Nil"],
      "17": ["Nil"],
      "18": ["Nil"]
    }
  },
  {
    rack_id: "RACK-12A",
    buyer: "OVS SPA",
    shelves: {
      "01": ["Care Label", "Sewing Thread"],
      "02": ["Button", "Sewing Thread"],
      "03": ["Hang Tag", "Elastic"],
      "04": ["Sewing Thread"],
      "05": ["Elastic"],
      "06": ["Elastic"],
      "07": ["Sewing Thread"],
      "08": ["Sewing Thread"],
      "09": ["Lace"],
      "10": ["Main Label", "Size Label"],
      "11": ["Hang Tag", "Sewing Thread"],
      "12": ["Elastic", "Drawstring"],
      "13": ["Sewing Thread"],
      "14": ["Sewing Thread"],
      "15": ["Sewing Thread", "Drawstring"],
      "16": ["Sewing Thread"],
      "17": ["Lace"],
      "18": ["Lace"]
    }
  },
  {
    rack_id: "RACK-12B",
    buyer: "OVS SPA",
    shelves: {
      "01": ["Sewing Thread"],
      "02": ["Elastic"],
      "03": ["Sewing Thread"],
      "04": ["Sewing Thread"],
      "05": ["Sewing Thread"],
      "06": ["Elastic"],
      "07": ["Sewing Thread"],
      "08": ["Sewing Thread"],
      "09": ["Lace"],
      "10": ["Sewing Thread"],
      "11": ["Sewing Thread"],
      "12": ["Elastic", "Drawstring"],
      "13": ["Elastic"],
      "14": ["Elastic"],
      "15": ["Elastic"],
      "16": ["Sewing Thread"],
      "17": ["Elastic", "Drawstring"],
      "18": ["Elastic"]
    }
  },
  {
    rack_id: "RACK-13A",
    buyer: "OVS SPA",
    shelves: {
      "01": ["Sewing Thread"],
      "02": ["Elastic"],
      "03": ["Elastic"],
      "04": ["Sewing Thread"],
      "05": ["Button", "Pin"],
      "06": ["Elastic"],
      "07": ["Elastic"],
      "08": ["Elastic"],
      "09": ["Elastic"],
      "10": ["Main Label"],
      "11": ["Elastic"],
      "12": ["Hang Tag"],
      "13": ["Elastic"],
      "14": ["Sewing Thread"],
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
      "02": ["Care Label"],
      "03": ["Elastic", "Rubber"],
      "04": ["RFID Label"],
      "05": ["Elastic"],
      "06": ["Hang Tag", "Barcode"],
      "07": ["Elastic"],
      "08": ["RFID Label"],
      "09": ["OLD FILE"],
      "10": ["Sewing Thread"],
      "11": ["Main Label"],
      "12": ["Elastic", "Plastic Clip"],
      "13": ["Sewing Thread"],
      "14": ["Nil"],
      "15": ["Nil"],
      "16": ["Nil"],
      "17": ["Nil"],
      "18": ["File"]
    }
  },
  {
    rack_id: "RACK-14A",
    buyer: "UTG",
    shelves: {
      "01": ["Main Label"],
      "02": ["Elastic"],
      "03": ["Hang Tag", "Elastic"],
      "04": ["Elastic"],
      "05": ["Elastic"],
      "06": ["Elastic"],
      "07": ["Elastic"],
      "08": ["Elastic"],
      "09": ["Elastic"],
      "10": ["Sewing Thread"],
      "11": ["Nil"],
      "12": ["Nil"],
      "13": ["Sewing Thread"],
      "14": ["Sewing Thread"],
      "15": ["Elastic"],
      "16": ["Sewing Thread"],
      "17": ["Elastic"],
      "18": ["Elastic"]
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
      "11": ["Sewing Thread"],
      "12": ["Elastic"],
      "13": ["Sewing Thread"],
      "14": ["Elastic"],
      "15": ["Elastic"],
      "16": ["Sewing Thread"],
      "17": ["Poly Bag"],
      "18": ["Poly Bag"]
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
      "05": ["Gum Tape"],
      "06": ["File"],
      "07": ["Gum Tape"],
      "08": ["Gum Tape"],
      "09": ["Gum Tape"],
      "10": ["Gum Tape"],
      "11": ["Gum Tape"],
      "12": ["Gum Tape"],
      "13": ["Gum Tape"],
      "14": ["Gum Tape"],
      "15": ["Gum Tape"],
      "16": ["Gum Tape"],
      "17": ["Gum Tape"],
      "18": ["Gum Tape"]
    }
  },
  {
    rack_id: "RACK-16B",
    buyer: "BS-Name It",
    shelves: {
      "01": ["Sewing Thread"],
      "02": ["Elastic"],
      "03": ["Elastic"],
      "04": ["Elastic", "Lace"],
      "05": ["Elastic"],
      "06": ["Elastic"],
      "07": ["Sewing Thread"],
      "08": ["Elastic"],
      "09": ["Elastic"],
      "10": ["Elastic"],
      "11": ["Elastic"],
      "12": ["Elastic"],
      "13": ["Sewing Thread"],
      "14": ["Sewing Thread"],
      "15": ["Sewing Thread"],
      "16": ["Sewing Thread"],
      "17": ["Elastic"],
      "18": ["Elastic"]
    }
  },
  {
    rack_id: "RACK-17B",
    buyer: "BS-Name It",
    shelves: {
      "01": ["Sewing Thread"],
      "02": ["Drawstring"],
      "03": ["Elastic", "Drawstring"],
      "04": ["Elastic"],
      "05": ["Elastic", "H-Tape"],
      "06": ["Tube Drawstring"],
      "07": ["Drawstring"],
      "08": ["Tube Drawstring"],
      "09": ["Drawstring"],
      "10": ["Sewing Thread"],
      "11": ["Sewing Thread"],
      "12": ["Tube Drawstring"],
      "13": ["Sewing Thread"],
      "14": ["H-Tape"],
      "15": ["Tube Drawstring"],
      "16": ["Tube Drawstring"],
      "17": ["H-Tape"],
      "18": ["Tube Drawstring"]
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
      "16": ["Elastic", "Drawstring"],
      "17": ["Sewing Thread"],
      "18": ["Poly Bag"]
    }
  },
  {
    rack_id: "RACK-20B",
    buyer: "OVS SPA",
    shelves: {
      "01": ["Mesh Fabric"],
      "02": ["Mesh Fabric"],
      "03": ["Button", "Eyelet"],
      "04": ["Elastic"],
      "05": ["Fabric"],
      "06": ["Elastic", "Mesh"],
      "07": ["Elastic", "Mesh"],
      "08": ["Elastic", "Mesh"],
      "09": ["Elastic"],
      "10": ["Elastic"],
      "11": ["Eyelet"],
      "12": ["Elastic", "Button"],
      "13": ["Elastic"],
      "14": ["Numbering Sticker"],
      "15": ["Elastic"],
      "16": ["Mesh", "Elastic"],
      "17": ["Elastic"],
      "18": ["Elastic"]
    }
  },
  {
    rack_id: "RACK-15A",
    buyer: "General",
    shelves: {
      "01": ["White Paper"],
      "02": ["White Paper"],
      "03": ["White Paper"],
      "04": ["Inverter"],
      "05": ["Fabric"],
      "06": ["PVC Pipe"],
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
      "08": ["PVC Pipe"],
      "09": ["Bushing"],
      "10": ["Bushing"],
      "11": ["Bushing"],
      "12": ["Angle"],
      "13": ["Angle"],
      "14": ["Angle"],
      "15": ["Angle"],
      "16": ["Angle"],
      "17": ["Angle"],
      "18": ["Angle"]
    }
  },
  {
    rack_id: "RACK-17A",
    buyer: "General",
    shelves: {
      "01": ["Production File"],
      "02": ["Personal File"],
      "03": ["Personal File"],
      "04": ["Book"],
      "05": ["Book"],
      "06": ["Book"],
      "07": ["Light Fan"],
      "08": ["Exhaust Fan"],
      "09": ["Book"],
      "10": ["Book"],
      "11": ["Book"],
      "12": ["Chalk", "Angle"],
      "13": ["Book"],
      "14": ["Spot Lifter"],
      "15": ["Chemical", "Room Spray"],
      "16": ["Resin", "Fabric Thickener"],
      "17": ["Ceiling Fan"],
      "18": ["Ceiling Fan"]
    }
  },
  {
    rack_id: "RACK-18A",
    buyer: "General",
    shelves: {
      "01": ["Air Pipe"],
      "02": ["Wheel"],
      "03": ["Valve"],
      "04": ["Valve"],
      "05": ["Gypsum Board"],
      "06": ["Iron Net"],
      "07": ["Flow Switch"],
      "08": ["Flow Switch"],
      "09": ["Motor"],
      "10": ["Motor"],
      "11": ["Tyre"],
      "12": ["Tyre"],
      "13": ["Uniform"],
      "14": ["Uniform"],
      "15": ["Uniform"],
      "16": ["Cargo Box"],
      "17": ["Water Bottle"],
      "18": ["Elbow"]
    }
  },
  {
    rack_id: "RACK-19A",
    buyer: "General",
    shelves: {
      "01": ["Barcode Ribbon"],
      "02": ["Barcode Sticker"],
      "03": ["Barcode Sticker"],
      "04": ["Electric Cable"],
      "05": ["Pin Holder"],
      "06": ["Gear Box"],
      "07": ["Fan"],
      "08": ["Regulator"],
      "09": ["Motor"],
      "10": ["Motor"],
      "11": ["Gasket"],
      "12": ["Gasket"],
      "13": ["Gasket"],
      "14": ["Gasket"],
      "15": ["Light Shade"],
      "16": ["Circuit Breaker"],
      "17": ["Glass Wool"],
      "18": ["Glass Wool"]
    }
  }
];

export const TOTAL_MASTER_RACKS = masterRackData.length; // 39 physical racks (19 Side A + 20 Side B)
export const TOTAL_MASTER_SHELVES = masterRackData.reduce(
  (sum, r) => sum + Object.keys(r.shelves).length,
  0
); // 702 total shelves

export function getMasterRackBuyerColor(buyer: string): string {
  const b = (buyer || '').toUpperCase();
  if (b.includes('ONLY & SONS') || b.includes('ONS')) return '#F59E0B';
  if (b.includes('ONLY')) return '#3B82F6';
  if (b.includes('OVS')) return '#8B5CF6';
  if (b.includes('NAME IT') || b.includes('NMT')) return '#EC4899';
  if (b.includes('UTG')) return '#10B981';
  if (b.includes('MAURICE')) return '#0EA5E9';
  if (b.includes('NEW LOOK')) return '#F43F5E';
  if (b.includes('M&S') || b.includes('MAS')) return '#14B8A6';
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
  if (rb === 'MAS / M&S') return cb.includes('M&S') || cb.includes('MAS') || cb.includes('MARKS');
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

function buildItemMatchKeywords(itemName: string): string[] {
  const s = (itemName || '').toLowerCase();
  const kw: string[] = [];
  if (s.includes('tube') && (s.includes('drawstring') || s.includes('cord'))) kw.push('tube drawstring', 'drawstring');
  else if (s.includes('drawstring') || s.includes('drawcord') || s.includes('cord')) kw.push('drawstring');
  if (s.includes('sewing thread') || s.includes('thread') || s.includes('50/2') || s.includes('40/2') || s.includes('spum') || s.includes('spun')) kw.push('sewing thread', 'thread');
  if (s.includes('lurex')) kw.push('lurex thread', 'sewing thread');
  if (s.includes('main & size') || s.includes('main label') || s.includes('mane label')) kw.push('main label', 'size label');
  if (s.includes('size label')) kw.push('size label');
  if (s.includes('care') || s.includes('wash label')) kw.push('care label');
  if (s.includes('rfid') || s.includes('qr')) kw.push('rfid label');
  if (s.includes('heat seal') || s.includes('htl')) kw.push('heat seal label', 'htl label');
  if (s.includes('hang tag') || s.includes('hangtag') || s.includes('oeko') || s.includes('gots') || s.includes('organic tag') || s.includes('glitter tag') || s.includes('wash tag')) kw.push('hang tag');
  if (s.includes('string')) kw.push('string', 'hang tag');
  if (s.includes('price ticket')) kw.push('price ticket', 'price sticker');
  if (s.includes('price sticker')) kw.push('price sticker', 'sticker');
  if (s.includes('numbering sticker')) kw.push('numbering sticker', 'sticker');
  if (s.includes('size sticker')) kw.push('size sticker', 'sticker');
  if (s.includes('sticker')) kw.push('sticker');
  if (s.includes('poly') || s.includes('bag')) kw.push('poly bag');
  if (s.includes('elastic')) kw.push('elastic');
  if (s.includes('snap button')) kw.push('snap button', 'button');
  if (s.includes('plastic button')) kw.push('plastic button', 'button');
  if (s.includes('button')) kw.push('button');
  if (s.includes('eyelet')) kw.push('eyelet');
  if (s.includes('zipper') || s.includes('zip')) kw.push('zipper');
  if (s.includes('lace')) kw.push('lace');
  if (s.includes('gum tape')) kw.push('gum tape');
  if (s.includes('h-tape') || s.includes('herringbone')) kw.push('h-tape');
  if (s.includes('back neck tape') || s.includes('neck tape') || s.includes('mobilon tape') || s.includes('tape')) kw.push('back neck tape', 'h-tape', 'elastic');
  if (s.includes('mesh') || s.includes('mash')) kw.push('mesh fabric', 'mesh');
  if (s.includes('tissue')) kw.push('tissue');
  if (s.includes('pearl')) kw.push('pearl');
  if (s.includes('tag pin')) kw.push('tag pin');
  if (s.includes('barcode')) kw.push('barcode', 'barcode sticker');
  if (s.includes('back board')) kw.push('back board');
  if (s.includes('clip')) kw.push('plastic clip');
  if (s.includes('fabric')) kw.push('fabric');
  return kw;
}

export function findBestMasterRackShelf(
  buyer: string,
  itemName: string,
  seed: number = 0
): { rackNo: string; shelfNo: string } {
  const s = (itemName || '').toLowerCase();
  const isGumTape = s.includes('gum tape');

  // Special dedicated Gum Tape bay
  if (isGumTape) {
    const gtRack = masterRackData.find((r) => r.rack_id === 'RACK-15B');
    if (gtRack) {
      const gtShelves = Object.entries(gtRack.shelves)
        .filter(([, arr]) => arr.some((x) => x.toLowerCase().includes('gum tape')))
        .map(([k]) => k);
      if (gtShelves.length > 0) {
        return { rackNo: 'RACK-15B', shelfNo: `S-${gtShelves[Math.abs(seed) % gtShelves.length]}` };
      }
    }
  }

  const keywords = buildItemMatchKeywords(itemName);
  const buyerRacks = masterRackData.filter((r) => doesBuyerMatchRack(buyer, r.buyer));
  const candidateRacks = buyerRacks.length > 0 ? buyerRacks : masterRackData.filter((r) => r.buyer !== 'General' && r.buyer !== 'Gum Tape');

  // 1. Exact buyer + exact item keyword match (skipping "Nil" / "Old File" / "File")
  if (keywords.length > 0) {
    for (const kw of keywords) {
      const hits: { rackNo: string; shelfNo: string }[] = [];
      for (const rack of candidateRacks) {
        for (const [shelfKey, shelfItems] of Object.entries(rack.shelves)) {
          const normalized = shelfItems.map((x) => x.toLowerCase());
          if (normalized.every((x) => x === 'nil' || x.includes('old file') || x === 'file')) continue;
          if (normalized.some((x) => x === kw || x.includes(kw))) {
            hits.push({ rackNo: rack.rack_id, shelfNo: `S-${shelfKey}` });
          }
        }
      }
      if (hits.length > 0) {
        return hits[Math.abs(seed) % hits.length];
      }
    }
  }

  // 2. Same buyer, any active non-Nil trims shelf
  const buyerAnyHits: { rackNo: string; shelfNo: string }[] = [];
  for (const rack of candidateRacks) {
    for (const [shelfKey, shelfItems] of Object.entries(rack.shelves)) {
      const normalized = shelfItems.map((x) => x.toLowerCase());
      if (normalized.every((x) => x === 'nil' || x.includes('old file') || x === 'file')) continue;
      buyerAnyHits.push({ rackNo: rack.rack_id, shelfNo: `S-${shelfKey}` });
    }
  }
  if (buyerAnyHits.length > 0) {
    return buyerAnyHits[Math.abs(seed) % buyerAnyHits.length];
  }

  // 3. Final fallback to first shelf of RACK-01A
  return { rackNo: 'RACK-01A', shelfNo: 'S-01' };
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
