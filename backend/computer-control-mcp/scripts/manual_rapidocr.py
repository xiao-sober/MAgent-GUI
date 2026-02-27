import argparse

import cv2
from rapidocr import RapidOCR


def main() -> int:
    parser = argparse.ArgumentParser(description="Manual RapidOCR test on a local image file.")
    parser.add_argument("image_path", help="Path to an image file (e.g. a screenshot PNG)")
    args = parser.parse_args()

    image_path = args.image_path
    img = cv2.imread(image_path)
    if img is None:
        print(f"Failed to load image: {image_path}")
        return 1

    print(f"Loaded image: {image_path}, shape: {img.shape}")
    engine = RapidOCR()
    output = engine(img)

    if not (hasattr(output, "boxes") and hasattr(output, "txts") and hasattr(output, "scores")):
        print(f"Unexpected RapidOCR output type: {type(output)}")
        print(output)
        return 2

    zipped_results = list(zip(output.boxes, output.txts, output.scores))
    print(f"Found {len(zipped_results)} text items in OCR result.")
    preview = str(zipped_results[:10]).encode("utf-8", errors="ignore").decode("utf-8", errors="ignore")
    print(f"First 10 items: {preview}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
