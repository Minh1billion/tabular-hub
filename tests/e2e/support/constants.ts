import path from 'node:path'

export const DATASET_KEY = 'sample_products'
export const SAMPLE_CSV = path.resolve(__dirname, '../data/sample_products.csv')
export const SAMPLE_ROWS = 12
export const SAMPLE_COLUMNS = ['id', 'product_name', 'category', 'price', 'stock', 'rating']
