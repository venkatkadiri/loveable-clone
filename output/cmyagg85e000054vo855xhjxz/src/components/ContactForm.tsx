import React, { useState } from 'react';

const ContactForm = () => {
  const [formData, setFormData] = useState({ name: '', email: '', message: '' });
  const [success, setSuccess] = useState(false);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData({ ...formData, [name]: value });
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    // Simulate sending message
    setSuccess(true);
  };

  return (
    <form onSubmit={handleSubmit} className='space-y-4'>
      <input name='name' placeholder='Your Name' onChange={handleChange} className='p-2 border rounded w-full' required />
      <input name='email' type='email' placeholder='Your Email' onChange={handleChange} className='p-2 border rounded w-full' required />
      <textarea name='message' placeholder='Your Message' onChange={handleChange} className='p-2 border rounded w-full' required></textarea>
      <button type='submit' className='bg-red-500 text-white p-2 rounded'>Send Message</button>
      {success && <p className='text-green-500'>Your message has been sent!</p>}
    </form>
  );
};

export default ContactForm;