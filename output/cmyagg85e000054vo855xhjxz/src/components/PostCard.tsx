import React from 'react';

const PostCard = ({ title, excerpt, imageUrl, date }) => {
  return (
    <div className='bg-white shadow-md rounded p-4'>
      <img src={imageUrl} alt={title} className='w-full rounded mb-4' />
      <h2 className='text-xl font-bold'>{title}</h2>
      <p className='text-gray-600'>{excerpt}</p>
      <p className='text-gray-400 text-sm'>{date}</p>
    </div>
  );
};

export default PostCard;